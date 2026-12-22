import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { exists } from "../src/core/fsutil.ts";
import { Library } from "../src/core/library.ts";
import { slug } from "../src/core/slug.ts";
import { addPage } from "../src/core/ops.ts";
import { normalizeRemote, type Workspace } from "../src/core/repo.ts";

const devices = [{ device: "iphone-14", orientation: "portrait" as const }];
const code = (n: number) => (e: { code: number }) => e.code === n;

describe("identities", () => {
  it("gives every form of a remote the same identity", () => {
    const want = "git:github.com/acme/shop";
    for (const url of ["git@github.com:Acme/Shop.git", "https://github.com/acme/shop", "ssh://git@github.com/Acme/Shop.git/", "https://user:pw@github.com/Acme/Shop.git"]) assert.equal(normalizeRemote(url), want);
    assert.equal(normalizeRemote("/srv/repo.git"), null);
  });
  it("makes readable ids", () => {
    assert.equal(slug("Coração da cidade"), "coracao-da-cidade");
    assert.equal(slug("***"), "untitled");
    assert.ok(slug("a".repeat(29) + " b c").length <= 30);
  });
});

describe("library", () => {
  let root: string;
  let library: Library;
  const workspace = (name: string): Workspace => ({ cwd: join(root, name), root: join(root, name), repos: ["git:github.com/acme/shop"], name: "Shop", branch: name });
  before(async () => {
    root = await mkdtemp(join(tmpdir(), "mockups-library-"));
    library = new Library(join(root, "home"));
    await mkdir(join(root, "one"));
    await mkdir(join(root, "two"));
  });
  after(() => rm(root, { recursive: true, force: true }));

  it("maps every worktree of a repo to one project", async () => {
    const a = await library.ensureProject(workspace("one"));
    const b = await library.ensureProject(workspace("two"));
    assert.equal(a.id, "shop");
    assert.equal(b.id, "shop");
    const other = await library.ensureProject({ ...workspace("two"), repos: ["path:/elsewhere"] });
    assert.equal(other.id, "shop-2");
  });

  it("chooses the set: explicit, bound, only one, else asks", async () => {
    await assert.rejects(library.resolve(workspace("one")), code(1));
    const web = { project: "shop", set: "web" };
    await library.createSet(web, { name: "Web", devices });
    assert.deepEqual(await library.resolve(workspace("one")), web);
    const app = { project: "shop", set: "app" };
    await library.createSet(app, { name: "App", devices });
    await assert.rejects(library.resolve(workspace("one")), code(1));
    await library.bind(join(root, "one"), app);
    assert.deepEqual(await library.resolve(workspace("one")), app);
    assert.deepEqual(await library.resolve(workspace("one"), "web"), web);
    await assert.rejects(library.resolve(workspace("two")), code(1));
    await assert.rejects(library.createSet(app, { name: "Again", devices }), code(5));
  });

  it("exports, refuses to overwrite, and imports the same set back", async () => {
    const ref = { project: "shop", set: "web" };
    await addPage(await library.open(ref), "home", { title: "Home", phase: "language" });
    const dest = join(root, "one", "design");
    await library.exportSet(ref, dest, false);
    assert.equal(await exists(join(dest, ".mockups", "set.json")), false);
    await assert.rejects(library.exportSet(ref, dest, false), code(5));
    await library.exportSet(ref, dest, true);
    const busy = join(root, "busy");
    await mkdir(busy);
    await writeFile(join(busy, "keep.txt"), "mine");
    await assert.rejects(library.exportSet(ref, busy, true), code(5));
    assert.equal(await readFile(join(busy, "keep.txt"), "utf8"), "mine");
    const copy = await library.importSet(dest, { project: "shop", set: "copy" }, "Copy");
    assert.equal((await copy.loadManifest()).value.name, "Copy");
    assert.equal((await copy.loadPage("home")).value.title, "Home");
  });

  it("moves sets to the trash and back", async () => {
    const ref = { project: "shop", set: "copy" };
    const entry = await library.trashSet(ref);
    await assert.rejects(library.open(ref), code(4));
    assert.deepEqual(await library.restore(entry.id), ref);
    await library.open(ref);
    const again = await library.trashSet(ref);
    await library.purge(again.id);
    await assert.rejects(library.restore(again.id), code(4));
    await assert.rejects(library.purge("../library"), code(4));
  });
});
