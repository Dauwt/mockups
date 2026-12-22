import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { addPage, addRound, addVariation, approve, init, present } from "../src/core/ops.ts";
import type { MockupSet } from "../src/core/set.ts";
import { buildSetView, pageOk, type Cover } from "../src/core/views.ts";

const HTML = '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><script src="/_mockups/runtime.js"></script></head><body>Hi</body></html>';

describe("covers", () => {
  let root: string;
  let set: MockupSet;
  before(async () => {
    root = await mkdtemp(join(tmpdir(), "mockups-views-"));
    set = await init(join(root, "set"), { name: "Test", devices: [{ device: "desktop-1440", orientation: "landscape" }] });
    for (const id of ["empty", "home", "phone"]) await addPage(set, id, { title: id, phase: "pages" });
    await round("home", "r1", ["a", "b"]);
    await round("phone", "r1", ["a"]);
  });
  after(() => rm(root, { recursive: true, force: true }));

  async function round(page: string, id: string, variations: string[]) {
    await addRound(set, page, id, { title: id, kind: "divergent" });
    for (const v of variations) await variation(page, id, v);
  }
  async function variation(page: string, id: string, v: string) {
    const file = join(set.roundDir(page, id), `${v}.html`);
    await writeFile(file, HTML);
    await addVariation(set, page, id, { id: v, label: v, file, lead: "One." });
  }
  async function edit(page: string, id: string, change: (round: any) => void) {
    const value = JSON.parse(await readFile(set.roundPath(page, id), "utf8"));
    change(value);
    await writeFile(set.roundPath(page, id), JSON.stringify(value));
  }
  const view = () => buildSetView(set, { project: "p", set: "s" }, { schema: 1, createdAt: "2026-01-01T00:00:00.000Z" });
  async function cover(id: string): Promise<Cover | undefined> {
    const page = (await view()).pages.find((p) => p.id === id);
    assert.ok(pageOk(page));
    return page.cover;
  }

  it("leaves out the cover of a page without mockups", async () => {
    assert.equal(await cover("empty"), undefined);
  });

  it("shows the live files until a round is presented, then the newest version", async () => {
    assert.equal((await cover("home"))?.version, null);
    assert.equal((await cover("home"))?.file, "a.html");
    await present(set, "home", "r1");
    await present(set, "home", "r1");
    assert.equal((await cover("home"))?.version, 2);
  });

  it("uses the device, query and themes of the first state", async () => {
    const phone = { device: "iphone-14", orientation: "portrait" };
    await edit("phone", "r1", (r) => (r.variations[0].states = [{ id: "s", label: "S", query: "view=x", devices: [phone], themes: ["dark"] }]));
    const c = await cover("phone");
    assert.deepEqual(c?.slot, phone);
    assert.ok(c.viewport.height > c.viewport.width);
    assert.equal(c.query, "view=x");
    assert.deepEqual(c.themes, ["dark"]);
  });

  it("shows the approved variation in the version that was approved", async () => {
    await approve(set, "home", { round: "r1", variation: "b", version: 1, by: "user" });
    const c = await cover("home");
    assert.equal(c?.file, "b.html");
    assert.equal(c.version, 1);
  });

  it("moves on to a newer round once it has mockups", async () => {
    await round("home", "r2", []);
    assert.equal((await cover("home"))?.round, "r1");
    await variation("home", "r2", "c");
    assert.equal((await cover("home"))?.round, "r2");
  });

  it("gives the set the picture of the page presented last", async () => {
    await present(set, "phone", "r1");
    assert.equal((await view()).cover?.page, "phone");
  });
});
