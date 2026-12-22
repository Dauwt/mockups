import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { withWriteLock } from "../src/core/fsutil.ts";
import { addPage, addRound, addVariation, approve, getPresentation, init, present, setStatus, submitFeedback } from "../src/core/ops.ts";
import { checkReferences, MockupSet, validateSet } from "../src/core/set.ts";

const HTML = (body: string, head = "") =>
  `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><script src="/_mockups/runtime.js"></script>${head}</head><body>${body}</body></html>`;

async function setup(): Promise<{ root: string; set: MockupSet }> {
  const root = await mkdtemp(join(tmpdir(), "mockups-test-"));
  const set = await init(join(root, "set"), { name: "Test", devices: [{ device: "iphone-14", orientation: "portrait" }] });
  await addPage(set, "home", { title: "Home", phase: "language" });
  await addRound(set, "home", "r1", { title: "Round 1", kind: "divergent" });
  const dir = set.roundDir("home", "r1");
  await writeFile(join(dir, "a.html"), HTML("<h1>A</h1>", '<link rel="stylesheet" href="../../../shared/tokens.css">'));
  await addVariation(set, "home", "r1", { id: "a", label: "A", file: join(dir, "a.html"), lead: "First." });
  const roundPath = set.roundPath("home", "r1");
  const round = JSON.parse(await readFile(roundPath, "utf8"));
  round.questions = [{ id: "q1", text: "Which?", kind: "choice", options: ["A", "B"] }];
  await writeFile(roundPath, JSON.stringify(round));
  return { root, set };
}

describe("present, snapshots and feedback", () => {
  let root: string;
  let set: MockupSet;
  before(async () => ({ root, set } = await setup()));
  after(() => rm(root, { recursive: true, force: true }));

  it("validates a clean set", async () => {
    const problems = await validateSet(set);
    assert.deepEqual(problems.filter((p) => p.level === "error"), []);
  });

  it("stores the place of a mockup as it is in a link, on every system", async () => {
    const dir = set.roundDir("home", "r1");
    await mkdir(join(dir, "nested"), { recursive: true });
    await writeFile(join(dir, "nested", "b.html"), HTML("<h1>B</h1>"));
    const entry = await addVariation(set, "home", "r1", { id: "b", label: "B", file: join(dir, "nested", "b.html"), lead: "Second." });
    assert.equal(entry.file, "nested/b.html");
  });

  it("freezes the round, shared/ and the resolved manifest", async () => {
    const { version } = await present(set, "home", "r1");
    assert.equal(version, 1);
    const snap = set.snapshotDir("home", "r1", 1);
    assert.match(await readFile(join(snap, "pages/home/r1/a.html"), "utf8"), /<h1>A<\/h1>/);
    assert.match(await readFile(join(snap, "shared/tokens.css"), "utf8"), /--color-bg/);
    const resolved = JSON.parse(await readFile(join(snap, "resolved.json"), "utf8"));
    assert.equal(resolved.version, 1);
    assert.ok(resolved.deviceDefinitions["iphone-14"]);
    // Later edits don't change v1.
    await writeFile(join(set.roundDir("home", "r1"), "a.html"), HTML("<h1>A2</h1>"));
    assert.match(await readFile(join(snap, "pages/home/r1/a.html"), "utf8"), /<h1>A<\/h1>/);
  });

  it("accepts feedback once per revision and rejects stale or unknown ids", async () => {
    const body = { version: 1, revision: 0, verdicts: { a: { verdict: "like" } }, answers: { q1: { choice: ["A"] } } };
    const saved = await submitFeedback(set, "home", "r1", 1, body);
    assert.equal(saved.revision, 1);
    assert.equal(saved.state, "answered");
    await assert.rejects(submitFeedback(set, "home", "r1", 1, body), (e: { code: number }) => e.code === 5);
    await assert.rejects(submitFeedback(set, "home", "r1", 1, { ...body, revision: 1, verdicts: { zzz: {} } }), (e: { code: number }) => e.code === 2);
  });

  it("keeps versions separate when presented again", async () => {
    const { version } = await present(set, "home", "r1");
    assert.equal(version, 2);
    assert.equal((await getPresentation(set, "home", "r1")).version, 2);
    assert.equal((await getPresentation(set, "home", "r1", 1)).revision, 1);
  });

  it("approves an exact snapshot and clears approval when reopened", async () => {
    await assert.rejects(approve(set, "home", { round: "r1", variation: "a", version: 9, by: "agent" }));
    const page = await approve(set, "home", { round: "r1", variation: "a", version: 1, by: "user" });
    assert.equal(page.status, "approved");
    const reopened = await setStatus(set, "home", "converging");
    assert.equal(reopened.approved, undefined);
    assert.equal(reopened.approvals?.length, 1);
    await assert.rejects(setStatus(set, "home", "implemented"));
  });
});

describe("reference checks", () => {
  let root: string;
  let set: MockupSet;
  before(async () => ({ root, set } = await setup()));
  after(() => rm(root, { recursive: true, force: true }));

  it("flags root-relative, escaping and missing references, and warns on external ones", async () => {
    await writeFile(
      join(set.roundDir("home", "r1"), "b.html"),
      HTML('<img src="/m/shared/x.png"><img src="../../../../secret.png"><img src="missing.png"><img src="https://example.com/x.png"><a href="?view=2">ok</a><style>html[data-src="open"] .x{}</style><script>el.innerHTML = \'<img src="\'+x.path+\'">\';</script>'),
    );
    const problems = await checkReferences(set, "home", "r1");
    const messages = problems.map((p) => `${p.level}: ${p.message}`).join("\n");
    assert.match(messages, /error: root-relative reference "\/m\/shared\/x.png"/);
    assert.match(messages, /error: reference "..\/..\/..\/..\/secret.png" leaves/);
    assert.match(messages, /error: reference "missing.png" points to a missing file/);
    assert.match(messages, /warning: external reference https:\/\/example.com/);
    assert.doesNotMatch(messages, /view=2/);
    assert.doesNotMatch(messages, /"open"|x\.path/);
  });
});

describe("write lock", () => {
  it("serializes concurrent writers", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mockups-lock-"));
    const order: string[] = [];
    await Promise.all(
      ["a", "b", "c"].map((name) =>
        withWriteLock(dir, async () => {
          order.push(`${name}+`);
          await new Promise((r) => setTimeout(r, 30));
          order.push(`${name}-`);
        }),
      ),
    );
    for (let i = 0; i < order.length; i += 2) assert.equal(order[i]!.slice(0, 1), order[i + 1]!.slice(0, 1));
    await rm(dir, { recursive: true, force: true });
  });
});
