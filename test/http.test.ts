import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { Library } from "../src/core/library.ts";
import { startApp, type RunningApp } from "../src/server/http.ts";

process.env.MOCKUPS_NOTIFY = "0";
const PORT = 4920;
/** Windows only lets administrators and developers make links; without the link the path must still not be found. */
const unlessWindows = (err: Error) => {
  if (process.platform !== "win32") throw err;
};
const ref = { project: "shop", set: "web" };

describe("app", () => {
  let root: string;
  let app: RunningApp;
  const at = `http://127.0.0.1:${PORT}`;
  const content = `http://127.0.0.1:${PORT + 1}`;
  const status = async (url: string, init?: RequestInit) => (await fetch(url, init)).status;
  const post = (name: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${at}/api/rpc/${name}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", "X-Mockups-Token": app.info.token, ...headers } });
  const ok = async (name: string, body: unknown) => {
    const res = await post(name, body);
    const value = await res.json();
    assert.equal(res.status, 200, JSON.stringify(value));
    return value;
  };
  const hostStatus = (port: number, path: string, host: string) => new Promise<number>((resolve) => request({ host: "127.0.0.1", port, path, headers: { Host: host } }, (r) => resolve(r.statusCode ?? 0)).end());

  before(async () => {
    root = await mkdtemp(join(tmpdir(), "mockups-http-"));
    app = await startApp(new Library(join(root, "home")), { port: PORT, lan: false, headless: true });
    const workspace = { cwd: root, root, repos: ["git:github.com/acme/shop"], name: "Shop", branch: null };
    await ok("library.create", { workspace, set: "web", name: "Web", devices: [{ device: "iphone-14", orientation: "portrait" }] });
    await ok("page.add", { ref, page: "home", title: "Home", phase: "language" });
    const { dir } = await ok("round.add", { ref, page: "home", round: "r1", title: "One", kind: "divergent" });
    await writeFile(join(root, "a.html"), "<h1>A</h1>");
    await ok("variation.add", { ref, page: "home", round: "r1", variation: { id: "a", label: "A", file: join(root, "a.html"), lead: "First" } });
    await ok("round.present", { ref, page: "home", round: "r1" });
    await writeFile(join(root, "outside.txt"), "secret");
    await symlink(join(root, "outside.txt"), join(dir, "link.txt")).catch(unlessWindows);
  });
  after(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  it("serves live and frozen files on the content origin, and nothing else", async () => {
    const s = `${content}/s/shop/web`;
    for (const path of ["/m/pages/home/r1/a.html", "/v/home/r1/1/pages/home/r1/a.html", "/v/home/r1/1/shared/tokens.css"]) assert.equal(await status(s + path), 200, path);
    assert.equal(await status(`${content}/_mockups/runtime.js`), 200);
    for (const path of ["/m/pages/%2e%2e/mockups.json", "/m/pages/..%2fmockups.json", "/m/.mockups/set.json", "/m/mockups.json", "/m/pages/home/r1/feedback.json", "/m/pages/home/r1/link.txt", "/v/home/r1/1/resolved.json"]) assert.equal(await status(s + path), 404, path);
    assert.equal(await status(`${s}/m/pages/home/r1/a.html`, { method: "POST" }), 405);
  });

  it("adds its script to framed mockups only, and leaves the files alone", async () => {
    for (const path of ["/m/pages/home/r1/a.html", "/v/home/r1/1/pages/home/r1/a.html"]) {
      const url = `${content}/s/shop/web${path}`;
      const plain = await fetch(url);
      assert.equal(await plain.text(), "<h1>A</h1>");
      const framed = await fetch(`${url}?mk=f1`);
      assert.match(await framed.text(), /^<h1>A<\/h1>\s*<script src="\/_mockups\/frame\.js"><\/script>\s*$/);
      assert.notEqual(framed.headers.get("etag"), plain.headers.get("etag"));
    }
    assert.doesNotMatch(await (await fetch(`${content}/s/shop/web/m/shared/tokens.css?mk=f1`)).text(), /frame\.js/);
    assert.equal(await status(`${content}/_mockups/frame.js`), 200);
    assert.equal(await status(`${content}/_mockups/http.ts`), 404);
  });

  it("lets a proxy on this computer say where it serves the app", async () => {
    const path = "/s/shop/web/m/pages/home/r1/a.html?mk=f1";
    const framers = async (headers: Record<string, string>) => (await fetch(content + path, { headers })).headers.get("content-security-policy");
    const own = `frame-ancestors 'self' http://localhost:${PORT} http://127.0.0.1:${PORT}`;
    const said = (host: string, proto = "https") => ({ "X-Forwarded-Host": host, "X-Forwarded-Proto": proto });
    assert.equal(await framers({}), own);
    assert.equal(await framers(said(`10.0.0.4:${PORT + 1}`)), `${own} https://10.0.0.4:${PORT}`);
    for (const wrong of [said("10.0.0.4:9"), said("10.0.0.4"), said(`10.0.0.4:${PORT + 1}`, "ftp"), said(`a b:${PORT + 1}`), said(`x;script-src *:${PORT + 1}`), { "X-Forwarded-Host": `10.0.0.4:${PORT + 1}` }]) assert.equal(await framers(wrong), own, JSON.stringify(wrong));
    // It decides nothing about who may get in.
    assert.equal((await post("page.add", { ref, page: "x", title: "X", phase: "pages" }, { ...said(`10.0.0.4:${PORT}`), "X-Mockups-Token": "wrong" })).status, 403);
    assert.equal(await hostStatus(PORT, "/api/health", `10.0.0.4:${PORT}`), 421);
  });

  it("tells a dashboard which reviews wait", async () => {
    const said = await (await fetch(`${at}/hub/status`)).json();
    assert.equal(said.summary, "1 to review");
    assert.deepEqual(said.needs_you, [{ id: "shop/web/home/r1/1", title: "Review Home, One", text: "Web", open: "/shop/web/home/r1" }]);
    assert.equal(await hostStatus(PORT, "/hub/status", "evil.example"), 421);
  });

  it("gives each set its own origin", async () => {
    const path = "/s/shop/web/m/pages/home/r1/a.html";
    assert.equal(await hostStatus(PORT + 1, path, `shop--web.localhost:${PORT + 1}`), 200);
    assert.equal(await hostStatus(PORT + 1, path, `shop--other.localhost:${PORT + 1}`), 404);
    assert.equal(await hostStatus(PORT + 1, path, "evil.example"), 421);
    assert.equal(await hostStatus(PORT, "/api/health", "evil.example"), 421);
    assert.equal(await hostStatus(PORT, "/api/health", `shop--web.localhost:${PORT}`), 421);
  });

  it("needs the token for changes and refuses other origins", async () => {
    const body = { ref, archived: false };
    assert.equal((await post("set.archive", body, { "X-Mockups-Token": "nope" })).status, 403);
    assert.equal((await post("set.archive", body, { Origin: `http://shop--web.localhost:${PORT + 1}` })).status, 403);
    assert.equal((await post("overview", {}, { Origin: "http://evil.example" })).status, 403);
    assert.equal((await post("set.archive", body, { "Content-Type": "text/plain" })).status, 415);
    assert.equal((await post("set.archive", body, { Origin: at })).status, 200);
    assert.equal((await post("constructor", {})).status, 404);
    assert.equal((await post("set.put", { ref, source: join(root, "outside.txt"), dest: "../x.txt" })).status, 400);
  });

  it("wakes a waiting agent when feedback arrives", async () => {
    const round = { ref, page: "home", round: "r1" };
    const waiting = ok("round.wait", { ...round, version: 1, after: 0, ms: 5000 });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal((await ok("app.status", {})).waiting.length, 1);
    const feedback = { version: 1, revision: 0, verdicts: { a: { verdict: "like" } }, answers: {} };
    assert.equal((await ok("round.submit", { ...round, feedback })).waited, true);
    assert.equal((await waiting).presentation.revision, 1);
    assert.equal((await ok("app.inbox", {})).agents[0].state, "unread", "whoever asked didn't say it was an agent");
    assert.equal((await post("round.submit", { ...round, feedback })).status, 409);
    assert.equal((await ok("inbox", {})).answered.length, 1);
    await ok("round.log", { ...round, version: 1, text: "A it is" });
    assert.equal((await ok("inbox", {})).answered.length, 0);
    assert.equal(await ok("round.wait", { ...round, version: 1, after: 1, ms: 0 }), null);
  });

  it("says who waits, who works and whether an answer was read", async () => {
    const agent = (root: string) => ({ "X-Mockups-Agent": encodeURIComponent(JSON.stringify({ root, branch: "feat/x" })) });
    const as = async (root: string, name: string, body: unknown) => (await post(name, body, agent(root))).json();
    const inbox = async () => ok("app.inbox", {});
    const states = async () => (await inbox()).agents.map((a: { state: string }) => a.state);
    await ok("round.present", { ref, page: "home", round: "r1" });
    const round = { ref, page: "home", round: "r1", version: 2 };
    assert.deepEqual(await states(), [], "nothing the app does for the user counts as an agent");
    assert.equal((await inbox()).yours[0].listening, false);

    const waiting = as("/a", "round.wait", { ...round, after: 0, ms: 5000 });
    await as("/b", "devices.list", { ref });
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(await states(), ["waiting", "working"], "two agents of one set, told apart by where they work");
    assert.equal((await inbox()).yours[0].listening, true);

    const answer = (revision: number) => ok("round.submit", { ref, page: "home", round: "r1", feedback: { version: 2, revision, verdicts: {}, answers: {}, notes: `n${revision}` } });
    await answer(0);
    assert.ok((await waiting).presentation);
    assert.ok((await states()).includes("read"));
    assert.equal((await ok("app.status", {})).waiting.filter((w: { version: number }) => w.version === 2).length, 0, "with the answer in hand it isn't waiting any more");
    await answer(1);
    assert.ok((await states()).includes("unread"), "a changed answer is unread again");
    await ok("round.feedback", { ref, page: "home", round: "r1" });
    assert.ok((await states()).includes("unread"), "the app's own pages don't count as reading");
    assert.equal((await fetch(`${at}/api/rpc/round.feedback`, { method: "POST", body: JSON.stringify({ ref, page: "home", round: "r1" }), headers: { "Content-Type": "application/json", ...agent("/c") } })).status, 200);
    assert.ok((await states()).includes("unread"), "nor does a caller without the token");
    await as("/a", "round.feedback", { ref, page: "home", round: "r1" });
    assert.ok((await states()).includes("read"));
    await ok("round.log", { ...round, text: "Done" });
    assert.ok(!(await states()).includes("read"));
  });

  it("lets only the app and the same set frame a mockup", async () => {
    const { headers } = await fetch(`${content}/s/shop/web/m/pages/home/r1/a.html?mk=f1`);
    assert.equal(headers.get("content-security-policy"), `frame-ancestors 'self' http://localhost:${PORT} http://127.0.0.1:${PORT}`);
  });

  it("gives the answer even when the set is locked", async () => {
    const round = { ref, page: "home", round: "r1" };
    await ok("round.present", round);
    const { version } = (await ok("round.present", round)) as { version: number };
    await ok("round.submit", { ...round, feedback: { version, revision: 0, verdicts: {}, answers: {}, notes: "Here" } });
    const lock = join(app.hub.library.setDir(ref), ".mockups", "write.lock");
    await writeFile(lock, JSON.stringify({ pid: process.pid, nonce: "x", at: new Date().toISOString() }));
    const started = Date.now();
    const res = await post("round.feedback", round, { "X-Mockups-Agent": encodeURIComponent(JSON.stringify({ root: "/a", branch: null })) });
    assert.equal(((await res.json()) as { presentation: { notes: string } }).presentation.notes, "Here");
    assert.ok(Date.now() - started < 5000);
    await rm(lock);
  });

  it("doesn't bring back a set that is deleted during an upload", async () => {
    const other = { project: "shop", set: "gone" };
    await ok("library.create", { workspace: { cwd: root, root, repos: ["git:github.com/acme/shop"], name: "Shop", branch: null }, set: "gone", name: "Gone", devices: [{ device: "iphone-14", orientation: "portrait" }] });
    const image = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(200_000)]);
    const answer = new Promise<number>((resolve) => {
      const req = request({ host: "127.0.0.1", port: PORT, path: "/api/images/shop/gone", method: "POST", headers: { Host: `localhost:${PORT}`, "Content-Type": "application/octet-stream", "Content-Length": image.length, "X-Mockups-Token": app.info.token } }, (r) => resolve(r.statusCode ?? 0));
      req.write(image.subarray(0, 100_000));
      setTimeout(async () => {
        await ok("set.trash", { ref: other });
        req.end(image.subarray(100_000));
      }, 60);
    });
    assert.equal(await answer, 404);
    const [entry] = (await ok("trash.list", {})) as { id: string; set: string }[];
    await ok("trash.restore", { id: entry!.id });
    await ok("set.archive", { ref: other, archived: true }); // Its lock wasn't left behind.
  });
});
