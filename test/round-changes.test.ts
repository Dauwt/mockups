import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileChanges, manifestChanges, touches } from "../src/core/round-changes.ts";
import type { ResolvedRound } from "../src/core/schema.ts";
import { MockupSet } from "../src/core/set.ts";

const slot = { device: "iphone-14", orientation: "portrait" as const };
const round = (more: Partial<ResolvedRound> = {}): ResolvedRound => ({
  schema: 1, id: "r1", title: "One", kind: "converged", brief: "", page: "home", version: 1, devices: [slot], questions: [], deviceDefinitions: {},
  variations: ["a", "b"].map((id) => ({ id, label: id.toUpperCase(), file: `${id}.html`, lead: "x", states: [{ id: "default", label: "Default", query: "", devices: [slot], themes: ["light" as const] }] })),
  ...more,
});

describe("changes between versions", () => {
  let dir: string;
  let set: MockupSet;
  before(async () => {
    dir = await mkdtemp(join(tmpdir(), "mockups-changes-"));
    set = new MockupSet(dir);
    await mkdir(join(dir, "pages/home/r1"), { recursive: true });
    await mkdir(join(dir, "shared"));
    for (const [f, text] of [["pages/home/r1/a.html", "a"], ["pages/home/r1/b.html", "b"], ["shared/tokens.css", "t"], ["pages/home/r1/feedback.json", "{}"]] as const) await writeFile(join(dir, f), text);
    const snapshot = set.snapshotDir("home", "r1", 1);
    await cp(join(dir, "pages"), join(snapshot, "pages"), { recursive: true });
    await cp(join(dir, "shared"), join(snapshot, "shared"), { recursive: true });
  });
  after(() => rm(dir, { recursive: true, force: true }));

  it("compares files by content, and leaves feedback out", async () => {
    await writeFile(join(dir, "pages/home/r1/feedback.json"), '{"more":1}');
    assert.deepEqual(await fileChanges(set, "home", "r1", 1, null), { added: [], removed: [], changed: [] });
    await writeFile(join(dir, "pages/home/r1/b.html"), "b2");
    await writeFile(join(dir, "pages/home/r1/new.svg"), "<svg/>");
    assert.deepEqual(await fileChanges(set, "home", "r1", 1, null), { added: ["pages/home/r1/new.svg"], removed: [], changed: ["pages/home/r1/b.html"] });
  });

  it("knows which variations a file can affect", () => {
    const only = (f: string) => ({ added: [], removed: [], changed: [f] });
    assert.equal(touches(only("pages/home/r1/b.html"), round(), "a"), false);
    assert.equal(touches(only("pages/home/r1/b.html"), round(), "b"), true);
    assert.equal(touches(only("shared/tokens.css"), round(), "a"), true);
  });

  it("tells states, questions and devices apart from files", () => {
    const next = round({ devices: [slot, { device: "ipad-10", orientation: "landscape" }], questions: [{ id: "q1", text: "Which?", kind: "text" }] });
    next.variations[0]!.states.push({ id: "empty", label: "Empty", query: "view=empty", devices: [slot], themes: ["light"] });
    next.variations[1]!.label = "Better";
    assert.deepEqual(manifestChanges(round(), next), ["a: States added: empty", 'b: label "B" → "Better"', "Questions added: q1", "Devices added: ipad-10:landscape"]);
    assert.deepEqual(manifestChanges(round(), round()), []);
  });
});
