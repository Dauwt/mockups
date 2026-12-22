import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { exists } from "../src/core/fsutil.ts";
import { IMAGE_LIMITS, sniffImage } from "../src/core/image.ts";
import { addImage, cleanUploads, readImage, UPLOAD_DAYS, withImagePaths } from "../src/core/image-store.ts";
import { Library } from "../src/core/library.ts";
import { addPage, addRound, addVariation, feedbackMarkdown, getPresentation, present, put, submitFeedback } from "../src/core/ops.ts";
import { feedbackFile } from "../src/core/schema.ts";
import type { MockupSet } from "../src/core/set.ts";
import { buildSetView, contextMarkdown } from "../src/core/views.ts";
import { startApp, type RunningApp } from "../src/server/http.ts";

process.env.MOCKUPS_NOTIFY = "0";
const code = (n: number) => (e: { code: number }) => e.code === n;
/** A picture of its own for every `n`. */
const png = (n: number | string) => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(`picture ${n}`)]);
const ref = { project: "shop", set: "web" };

async function fill(set: MockupSet) {
  await addPage(set, "home", { title: "Home", phase: "language" });
  await addRound(set, "home", "r1", { title: "One", kind: "divergent", questions: [{ id: "q1", text: "Which?", kind: "choice", options: ["A"] }] });
  const file = join(set.roundDir("home", "r1"), "a.html");
  await writeFile(file, "<h1>A</h1>");
  await addVariation(set, "home", "r1", { id: "a", label: "A", file, lead: "First" });
  await present(set, "home", "r1");
}
const send = async (set: MockupSet, feedback: object) => {
  const { revision } = await getPresentation(set, "home", "r1", 1);
  return submitFeedback(set, "home", "r1", 1, { version: 1, revision, verdicts: {}, answers: {}, ...feedback });
};

describe("image types", () => {
  it("are told by the bytes alone", () => {
    const is = (hex: string) => sniffImage(Buffer.from(hex, "hex"));
    assert.equal(is("89504e470d0a1a0a00"), "png");
    assert.equal(is("ffd8ffe000"), "jpg");
    assert.equal(sniffImage(Buffer.from("GIF89a...")), "gif");
    assert.equal(sniffImage(Buffer.from("RIFF\x01\x02\x03\x04WEBPVP8 ")), "webp");
    for (const text of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "<!doctype html>", "RIFF1234WAVE", "GIF", ""]) assert.equal(sniffImage(Buffer.from(text)), null, text);
  });
});

describe("images in feedback", () => {
  let root: string;
  let library: Library;
  let set: MockupSet;
  before(async () => {
    root = await mkdtemp(join(tmpdir(), "mockups-images-"));
    library = new Library(join(root, "home"));
    await library.createProject("shop", "Shop", []);
    set = await library.createSet(ref, { name: "Web", devices: [{ device: "iphone-14", orientation: "portrait" }] });
    await fill(set);
  });
  after(() => rm(root, { recursive: true, force: true }));

  it("keeps feedback written before images valid, and refuses names that aren't ours", () => {
    const old = { version: 1, presentedAt: "2026-01-01T00:00:00.000Z", state: "answered", revision: 1, verdicts: { a: { keep: "x" } }, answers: { q: { text: "y" } }, notes: "z" };
    assert.deepEqual(feedbackFile.parse({ schema: 1, presentations: [old] }).presentations[0], old);
    for (const name of ["../../secret.png", "a.png", `${"a".repeat(64)}.svg`, `/${"a".repeat(64)}.png`, `${"a".repeat(64)}.png\n`]) {
      assert.equal(feedbackFile.safeParse({ schema: 1, presentations: [{ ...old, notesImages: [name] }] }).success, false, name);
    }
  });

  it("names files by content and refuses what isn't an image or is too large", async () => {
    const { name } = await addImage(set, png(1));
    assert.match(name, /^[0-9a-f]{64}\.png$/);
    assert.equal((await addImage(set, png(1))).name, name);
    assert.deepEqual(await readdir(set.uploadsDir), [name]);
    await assert.rejects(addImage(set, Buffer.from("<svg/>")), code(2));
    await assert.rejects(addImage(set, Buffer.concat([png(1), Buffer.alloc(IMAGE_LIMITS.bytes)])), code(2));
  });

  it("gives agents the path of each image next to its answer", async () => {
    const names = await Promise.all([1, 2, 3, 4].map(async (n) => (await addImage(set, png(n))).name));
    const [keep, note, answer, notes] = names as [string, string, string, string];
    await send(set, { verdicts: { a: { verdict: "like", keep: "This", keepImages: [keep], noteImages: [note] } }, answers: { q1: { choice: ["Other"], text: "So", images: [answer] } }, notesImages: [notes] });
    assert.deepEqual(await readdir(set.uploadsDir), []);
    const saved = await getPresentation(set, "home", "r1", 1);
    const at = (name: string) => join(set.imagesDir, name);
    const said = withImagePaths(set, saved);
    assert.deepEqual(said.verdicts.a, { verdict: "like", keep: "This", keepImages: [at(keep)], noteImages: [at(note)] });
    assert.deepEqual(said.answers.q1?.images, [at(answer)]);
    assert.deepEqual(said.notesImages, [at(notes)]);
    const text = await feedbackMarkdown(set, "home", "r1", saved);
    assert.ok(text.includes(`  - Keep: This\n    - Image: ${at(keep)}\n  - Note: (see image)\n    - Image: ${at(note)}`), text);
    assert.ok(text.includes(`   - Other · So\n     - Image: ${at(answer)}`), text);
    assert.ok(text.includes(`(see image)\n\n- Image: ${at(notes)}`), text);
    for (const name of names) assert.ok((await readFile(at(name))).equals(png(names.indexOf(name) + 1)));
    const view = await buildSetView(set, ref, await library.meta(ref));
    assert.match(contextMarkdown(view, set.dir, "http://x"), /answered home\/r1 v1 with 4 images/);
  });

  it("never loses an image that was sent, also when a later revision drops it", async () => {
    const [name] = (await getPresentation(set, "home", "r1", 1)).notesImages!;
    await send(set, { notes: "Without images" });
    assert.equal((await getPresentation(set, "home", "r1", 1)).notesImages, undefined);
    const longAgo = new Date(0);
    await utimes(join(set.imagesDir, name!), longAgo, longAgo);
    await cleanUploads(set);
    assert.ok(await exists(join(set.imagesDir, name!)));
    // And it can be sent again without uploading it.
    await send(set, { notesImages: [name] });
  });

  it("refuses images it doesn't have, too many and too much, and changes nothing", async () => {
    const { revision } = await getPresentation(set, "home", "r1", 1);
    const { name } = await addImage(set, png("kept"));
    await assert.rejects(send(set, { notesImages: [name, `${"0".repeat(64)}.png`] }), code(2));
    const many = await Promise.all(Array.from({ length: IMAGE_LIMITS.count + 1 }, async (_, i) => (await addImage(set, png(`many ${i}`))).name));
    await assert.rejects(send(set, { notesImages: many }), code(2));
    const heavy = await Promise.all([1, 2, 3, 4, 5].map(async (n) => (await addImage(set, Buffer.concat([png(`heavy ${n}`), Buffer.alloc(13 * 1024 * 1024)]))).name));
    await assert.rejects(send(set, { notesImages: heavy }), code(2));
    assert.equal((await getPresentation(set, "home", "r1", 1)).revision, revision);
    assert.ok(await exists(join(set.uploadsDir, name)));
  });

  it("cleans up only old uploads, and showing one keeps it", async () => {
    const [old, seen, recent] = await Promise.all(["old", "seen", "recent"].map(async (n) => (await addImage(set, png(n))).name));
    const past = new Date(Date.now() - (UPLOAD_DAYS + 1) * 86_400_000);
    for (const name of [old, seen]) await utimes(join(set.uploadsDir, name!), past, past);
    await readImage(set, seen!);
    await cleanUploads(set);
    assert.deepEqual(await Promise.all([old, seen, recent].map((n) => exists(join(set.uploadsDir, n!)))), [false, true, true]);
    await assert.rejects(send(set, { notesImages: [old] }), code(2));
  });

  it("reads nothing but images", async () => {
    await writeFile(join(root, "secret.png"), png("secret"));
    const link = `${"1".repeat(64)}.png`;
    const page = `${"2".repeat(64)}.png`;
    await symlink(join(root, "secret.png"), join(set.imagesDir, link)).catch((err: Error) => {
      if (process.platform !== "win32") throw err; // Only administrators and developers may make links there.
    });
    await writeFile(join(set.imagesDir, page), "<script>alert(1)</script>");
    for (const name of [link, page, "../set.json", "..%2fset.json", `${"3".repeat(64)}.png`]) await assert.rejects(readImage(set, name), code(4), name);
  });

  it("travels with export, import, archive and trash, without unsent uploads", async () => {
    const [name] = (await getPresentation(set, "home", "r1", 1)).notesImages!;
    const dest = join(root, "export");
    await library.exportSet(ref, dest, false);
    assert.equal(await exists(join(dest, ".mockups", "uploads")), false);
    assert.match(await readFile(join(dest, ".gitignore"), "utf8"), /^!\.mockups\/images\/$/m);
    await writeFile(join(dest, ".mockups", "images", "evil.html"), "<script></script>");
    const copy = await library.importSet(dest, { project: "shop", set: "copy" });
    const files = await readdir(copy.imagesDir);
    assert.ok(files.includes(name!));
    assert.ok(!files.includes("evil.html") && !files.includes(`${"1".repeat(64)}.png`));
    assert.deepEqual((await getPresentation(copy, "home", "r1", 1)).notesImages, [name]);
    assert.ok((await readImage(copy, name!)).length);
    // A folder exported before images has none.
    await rm(join(dest, ".mockups", "images"), { recursive: true });
    await library.importSet(dest, { project: "shop", set: "older" });

    await library.setArchived(ref, true);
    await library.setArchived(ref, false);
    await library.restore((await library.trashSet(ref)).id);
    assert.ok((await readImage(await library.open(ref), name!)).length);
  });
  it("isn't replaced by an older copy of a round", async () => {
    const copy = await mkdtemp(join(tmpdir(), "mockups-copy-"));
    await writeFile(join(copy, "feedback.json"), JSON.stringify({ schema: 1, presentations: [] }));
    await writeFile(join(copy, "new.html"), "<p>New</p>");
    const before = await getPresentation(set, "home", "r1");
    assert.equal((await put(set, copy, "pages/home/r1")).keptFeedback, true);
    assert.deepEqual(await getPresentation(set, "home", "r1"), before);
    assert.ok(await exists(join(set.dir, "pages", "home", "r1", "new.html")));
    await rm(copy, { recursive: true });
  });
});

describe("the image route", () => {
  const PORT = 4924;
  const at = `http://127.0.0.1:${PORT}`;
  const url = `${at}/api/images/shop/web`;
  let root: string;
  let app: RunningApp;
  const post = (body: BodyInit, headers: Record<string, string> = {}, to = url) => fetch(to, { method: "POST", body, headers: { "Content-Type": "application/octet-stream", "X-Mockups-Token": app.info.token, ...headers } });
  before(async () => {
    root = await mkdtemp(join(tmpdir(), "mockups-image-route-"));
    const library = new Library(join(root, "home"));
    await library.createProject("shop", "Shop", []);
    await library.createSet(ref, { name: "Web", devices: [{ device: "iphone-14", orientation: "portrait" }] });
    await mkdir(join(root, "home", "state"), { recursive: true });
    app = await startApp(library, { port: PORT, lan: false, headless: true });
  });
  after(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  it("checks the token, origin, type, size and content like every other write", async () => {
    assert.equal((await post(png(1), { "X-Mockups-Token": "nope" })).status, 403);
    assert.equal((await post(png(1), { Origin: "http://evil.example" })).status, 403);
    assert.equal((await post(png(1), { Origin: `http://shop--web.localhost:${PORT + 1}` })).status, 403);
    assert.equal((await post(png(1), { "Content-Type": "text/plain" })).status, 415);
    assert.equal((await post(png(1), { "Content-Type": "image/png" })).status, 415);
    assert.equal((await post("<svg xmlns='http://www.w3.org/2000/svg'/>")).status, 422);
    const large = await post(Buffer.alloc(IMAGE_LIMITS.bytes + 1));
    assert.equal(large.status, 400);
    assert.match(((await large.json()) as { error: string }).error, /15 MB/);
    for (const to of [`${at}/api/images/shop/nope`, `${at}/api/images/%2e%2e/web`, `${at}/api/images/..%2f..%2fshop/web`, `${at}/api/images`]) assert.equal((await post(png(1), {}, to)).status, 404, to);
    assert.equal((await fetch(url)).status, 405);
  });

  it("serves an image as a picture that can't run or be embedded elsewhere", async () => {
    const { name } = (await (await post(png(1), { Origin: at })).json()) as { name: string };
    const res = await fetch(`${url}/${name}`);
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("content-security-policy"), "default-src 'none'; sandbox");
    assert.equal(res.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(png(1)));
    assert.equal((await fetch(`${url}/${name}`, { headers: { "If-None-Match": `"${name}"` } })).status, 304);
    for (const path of ["set.json", "..%2fset.json", `${"0".repeat(64)}.png`, `${name}/x`]) assert.equal((await fetch(`${url}/${path}`)).status, 404, path);
    // Mockups live on the other origin, and it doesn't have them.
    assert.equal((await fetch(`http://127.0.0.1:${PORT + 1}/s/shop/web/m/.mockups/uploads/${name}`)).status, 404);
  });
});
