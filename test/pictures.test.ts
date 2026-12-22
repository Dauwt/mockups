/** Pictures of mockups: which one belongs to which files. Making one is skipped when the browser isn't installed. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { chromium } from "playwright-core";
import { Library } from "../src/core/library.ts";
import { Pictures, type PictureOf } from "../src/server/pictures.ts";

describe("pictures of mockups", () => {
  const ref = { project: "shop", set: "web" };
  const long = new Date(Date.now() - 60_000);
  let root: string;
  let dir: string;
  let library: Library;
  let server: Server;
  let url: string;
  const of = (more: Partial<PictureOf> = {}): PictureOf => ({ ref, page: "home", round: "r1", version: null, url: `${url}/a.html?theme=dark`, viewport: { width: 400, height: 300 }, box: { width: 200, height: 100 }, ...more });
  const write = async (path: string, text: string, at = long) => {
    await writeFile(join(dir, path), text);
    await utimes(join(dir, path), at, at);
  };

  before(async () => {
    root = await mkdtemp(join(tmpdir(), "mockups-pictures-"));
    library = new Library(root);
    dir = library.setDir(ref);
    await mkdir(join(dir, "pages/home/r1"), { recursive: true });
    await mkdir(join(dir, "shared"), { recursive: true });
    await write("pages/home/r1/a.html", "<h1>A</h1>");
    await write("shared/tokens.css", ":root{}");
    server = createServer((_req, res) => res.setHeader("Content-Type", "text/html").end("<body style='background:#c00'><h1>A</h1>"));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  after(async () => {
    server.close();
    await rm(root, { recursive: true, force: true });
  });

  it("has another one for every theme, size and change of the files, and none while they change", async () => {
    const pictures = new Pictures(library, () => {});
    try {
      const id = async (more?: Partial<PictureOf>) => {
        pictures.changed("shop/web");
        return (await pictures.of(of(more)))?.id;
      };
      const first = await id();
      assert.ok(first);
      assert.equal(await id(), first);
      const others = [await id({ url: `${url}/a.html?theme=light` }), await id({ viewport: { width: 300, height: 400 } })];
      await write("shared/tokens.css", ":root{--a:1}");
      others.push(await id());
      await write("pages/home/r1/feedback.json", "{}");
      assert.equal(await id(), others[2], "feedback isn't part of a mockup");
      assert.equal(new Set([first, ...others]).size, 4);
      await write("pages/home/r1/a.html", "<h1>B</h1>", new Date());
      assert.equal(await id(), undefined, "an agent is still at it");
      await write("pages/home/r1/a.html", "<h1>A</h1>");
      assert.equal(await id({ version: 3 }), undefined, "a version that was never presented");
    } finally {
      pictures.close();
    }
  });

  it("makes it in the background, and still has it after a restart", { skip: !existsSync(chromium.executablePath()) && "no browser" }, async () => {
    let made: (ids: string[]) => void = () => {};
    const news = new Promise<string[]>((resolve) => (made = resolve));
    const pictures = new Pictures(library, made);
    await pictures.start();
    const asked = await pictures.of(of());
    assert.equal(asked?.ready, false);
    assert.equal(await pictures.read(asked!.id), null);
    assert.deepEqual(await news, [asked!.id]);
    const image = await pictures.read(asked!.id);
    assert.deepEqual([image!.readUInt32BE(16), image!.readUInt32BE(20)], [200, 150], "covers its box");
    pictures.close();
    assert.deepEqual(await readdir(pictures.dir), [`${asked!.id}.png`]);

    const again = new Pictures(library, () => {});
    await again.start();
    assert.deepEqual(await again.of(of()), { id: asked!.id, ready: true });
    assert.equal(await again.read("../../settings"), null);
    again.close();
  });
});
