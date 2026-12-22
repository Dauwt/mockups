/** Comments drawn on a picture: which screens, which part of them, and where the numbers go. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser } from "playwright-core";
import { around, commentSheetLines, drawComments, screensOf } from "../src/cli/comment-sheet.ts";
import { launchBrowser, type View } from "../src/cli/render.ts";
import type { Comment } from "../src/core/schema.ts";
import { SIZES } from "../src/core/sheet.ts";

const make = (number: number, selector: string, more: Partial<Comment> = {}): Comment => ({
  id: `comment${String(number).padStart(4, "0")}`,
  number,
  text: `Words ${number}`,
  variation: "a",
  state: "main",
  query: "",
  file: "pages/home/r1/a.html",
  device: "ipad-10",
  orientation: "landscape",
  display: "browser",
  theme: "light",
  viewport: { width: 1000, height: 600 },
  scroll: { x: 0, y: 0 },
  point: { x: 110, y: 110 },
  box: { x: 100, y: 100, width: 80, height: 30 },
  element: { selector, tag: "div", html: "<div>" },
  ...more,
});

describe("screens of comments", () => {
  it("puts together what was seen together", () => {
    const low = { box: { x: 100, y: 900, width: 80, height: 30 } };
    const screens = screensOf([make(1, "#a"), make(2, "#b"), make(3, "#c", { theme: "dark" }), make(4, "#d", { scroll: { x: 0, y: 50 } }), make(5, "#e", { scroll: { x: 0, y: 700 }, ...low })]);
    assert.deepEqual(screens.map((s) => s.comments.map((c) => c.number)), [[1, 2, 4], [3], [5]]);
  });
  it("shows what matters with room around it, and all of a small screen", () => {
    const crop = around([{ x: 500, y: 300, w: 80, h: 30 }], { width: 1440, height: 900 });
    assert.ok(crop.width < 700 && crop.x < 420 && crop.x + crop.width > 660 && crop.y < 220 && crop.y + crop.height > 410, JSON.stringify(crop));
    assert.deepEqual(around([{ x: 10, y: 10, w: 80, h: 30 }], { width: 390, height: 500 }), { x: 0, y: 0, width: 390, height: 500 });
    const corner = around([{ x: 1400, y: 880, w: 40, h: 20 }], { width: 1440, height: 900 });
    assert.deepEqual([corner.x + corner.width, corner.y + corner.height], [1440, 900]);
  });
  it("says so when there is nothing to draw", () => {
    assert.match(commentSheetLines({ sheets: [], notDrawn: [], notes: [] }, false).join("\n"), /Nothing to draw: no comments/);
    const lines = commentSheetLines({ sheets: [], notDrawn: [{ number: 3, reason: "it is gone" }], notes: [] }, true).join("\n");
    assert.match(lines, /None of the comments could be drawn[^]*#3, it is gone/);
  });
});

const PAGE = `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0}body{height:2000px;background:#fff}div{position:absolute;left:100px;width:80px;height:30px}</style>
<div id="a" style="top:100px;background:#00f"></div><div id="low" style="top:1200px;background:#0a0"></div><div id="big" style="top:200px;left:300px;width:500px;height:300px;background:#eee"></div>
<div id="panel" style="top:100px;left:850px;width:120px;height:200px;overflow:auto"><div id="deep" style="top:900px;left:0;background:#f80"></div></div>
<div id="under" style="top:560px"></div><div style="position:fixed;top:550px;left:0;width:400px;height:50px;background:#333"></div>`;
const available = existsSync(chromium.executablePath());

describe("comments on real pages", { skip: available ? false : "Chromium isn't installed" }, () => {
  let server: Server;
  let browser: Browser;
  let out: string;
  let at = "";
  before(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(PAGE);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    [browser, out] = await Promise.all([launchBrowser(), mkdtemp(join(tmpdir(), "mockups-comments-"))]);
  });
  after(async () => {
    await browser?.close();
    server?.close();
    await rm(out, { recursive: true, force: true });
  });
  const viewOf = (c: Comment): View => ({ url: at, width: c.viewport.width, height: c.viewport.height, dpr: 1, prepare: (page) => page.evaluate(({ x, y }) => scrollTo(x, y), c.scroll) });
  const draw = (...comments: Comment[]) => drawComments(browser, comments, viewOf, { outDir: out, name: "test", sheet: { budget: SIZES.standard, labels: true } });
  /** The colour at a place of the page, in the image. */
  const colourAt = async (sheet: Awaited<ReturnType<typeof draw>>["sheets"][number], x: number, y: number, render = 0) => {
    const r = sheet.renders[render]!;
    const page = await browser.newPage();
    const px = await page.evaluate(async ([data, x, y]) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      return [...ctx.getImageData(x as number, y as number, 1, 1).data].slice(0, 3).join();
    }, [(await readFile(sheet.path)).toString("base64"), Math.round(r.box.x + (x - r.area.x) * r.scale), Math.round(r.box.y + (y - r.area.y) * r.scale)] as const);
    await page.close();
    return px;
  };
  const MARK = "214,0,108";

  it("outlines the element, where it is on the page", async () => {
    const { sheets, notDrawn } = await draw(make(1, "#a"));
    assert.deepEqual(notDrawn, []);
    assert.equal(sheets.length, 1);
    assert.equal(await colourAt(sheets[0]!, 140, 115), "0,0,255");
    assert.equal(await colourAt(sheets[0]!, 140, 98), MARK);
    assert.equal(sheets[0]!.renders[0]!.is.comments, "#1");
  });
  it("opens it scrolled as the user had it", async () => {
    const { sheets, notDrawn } = await draw(make(1, "#low", { scroll: { x: 0, y: 1000 }, box: { x: 100, y: 1200, width: 80, height: 30 }, point: { x: 110, y: 1210 } }));
    assert.deepEqual(notDrawn, []);
    assert.equal(await colourAt(sheets[0]!, 140, 1215), "0,170,0");
    assert.ok(sheets[0]!.renders[0]!.area.y >= 1000);
  });
  it("marks the point in a large element, and the area the user drew", async () => {
    const box = { x: 300, y: 200, width: 500, height: 300 };
    const { sheets } = await draw(make(1, "#big", { box, point: { x: 700, y: 400 } }), make(2, "#big", { box, point: { x: 350, y: 250 }, area: { x: 350, y: 250, width: 100, height: 60 } }));
    assert.equal(sheets[0]!.renders.length, 1);
    assert.equal(await colourAt(sheets[0]!, 700, 400), MARK);
    assert.equal(await colourAt(sheets[0]!, 400, 248), MARK);
    assert.equal(await colourAt(sheets[0]!, 400, 280), "238,238,238");
  });
  it("brings into view what a panel has scrolled away", async () => {
    const { sheets, notDrawn } = await draw(make(1, "#deep", { box: { x: 850, y: 150, width: 80, height: 30 }, point: { x: 860, y: 160 } }));
    assert.deepEqual(notDrawn, []);
    assert.equal(sheets[0]!.renders.length, 1);
  });
  it("draws nothing for what isn't there or is covered, and says which", async () => {
    const { sheets, notDrawn } = await draw(make(4, "#gone"), make(2, "#under", { box: { x: 100, y: 560, width: 80, height: 30 }, point: { x: 110, y: 570 } }), make(1, "#a"));
    assert.deepEqual(notDrawn.map((n) => n.number), [2, 4]);
    assert.match(notDrawn[0]!.reason, /covers/);
    assert.match(notDrawn[1]!.reason, /isn't there/);
    assert.equal(sheets[0]!.renders[0]!.is.comments, "#1");
    assert.deepEqual((await draw(make(4, "#gone"))).sheets, []);
  });
});
