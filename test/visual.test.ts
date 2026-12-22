/** The visual commands on real pages. Needs the Chromium that `mockups setup` installs, and is skipped without it. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser } from "playwright-core";
import { launchBrowser, type View } from "../src/cli/render.ts";
import { compareViews, shootAreas, shootSheets, windows } from "../src/cli/visual.ts";
import { SIZES } from "../src/core/sheet.ts";
import { readImageSize } from "./png.ts";

const HEAD = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>*{box-sizing:border-box;margin:0}body{font:15px/20px sans-serif;background:#f4f2ee;color:#222}`;
const PAGES: Record<string, string> = {
  "/mockup": `${HEAD}.c{background:#fff;border:1px solid #ddd;border-radius:12px;padding:16px;margin:20px}.b{background:#b9542f;color:#fff;border:0;border-radius:8px;padding:10px 16px;font:700 14px/20px sans-serif;margin-left:20px}</style><div class="c"><h1 style="font-size:24px;line-height:30px">Harvest</h1><p>Three crates are ready</p></div><button class="b">Send crates</button>`,
  // The same to look at, with other elements.
  "/faithful": `${HEAD}</style><main><section style="background:rgb(255 255 255);border:1px solid #dddddd;border-radius:12px;padding:16px;margin:20px"><div><span style="font-size:24px;line-height:30px;font-weight:700;display:block">Harvest</span></div><div><span>Three crates</span><span> are ready</span></div></section><a href="#" role="button" style="display:inline-block;text-decoration:none;background:#b9542f;color:white;border-radius:8px;padding:10px 16px;font-weight:700;font-size:14px;margin-left:20px"><span>Send crates</span></a></main>`,
  "/changed": `${HEAD}.c{background:#fff;border:1px solid #ddd;border-radius:4px;padding:16px;margin:20px}.b{background:#2f6db9;color:#fff;border:0;border-radius:8px;padding:10px 16px;font:700 14px/20px sans-serif;margin-left:20px}</style><div class="c"><h1 style="font-size:20px;line-height:30px">Harvest</h1><p>Three crates are ready</p></div><button class="b">Send crates</button><p style="margin:20px">Added line</p>`,
  "/long": `${HEAD}</style>${Array.from({ length: 6 }, (_, i) => `<div style="height:500px;background:rgb(${i * 40} 90 160)">Part ${i}</div>`).join("")}`,
  "/broken": `${HEAD}</style><p>Hi</p><script>console.error("\\u001b[31mno data")</script><img src="/missing.png">`,
};

const size = { width: 400, height: 600, dpr: 2 };
const available = existsSync(chromium.executablePath());

describe("visual commands", { skip: available ? false : "Chromium isn't installed" }, () => {
  let server: Server;
  let browser: Browser;
  let out: string;
  let at = "";
  const view = (path: string, more: Partial<View> = {}): View => ({ url: at + path, ...size, ...more });
  const sheet = { budget: SIZES.standard, labels: true };
  const compared = (a: string, b: string, sameMarkup: boolean, ignore: string[] = []) =>
    compareViews(browser, [{ is: { state: "default" }, a: view(a), b: view(b) }], { sides: ["mockup", "build"], sameMarkup, tolerance: sameMarkup ? 1 : 4, ignore, outDir: out, sheet, allViews: false, name: "test", shared: "" });

  before(async () => {
    server = createServer((req, res) => {
      const body = PAGES[req.url!.split("?")[0]!];
      res.writeHead(body ? 200 : 404, { "Content-Type": "text/html" });
      res.end(body ?? "");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    [browser, out] = await Promise.all([launchBrowser(), mkdtemp(join(tmpdir(), "mockups-visual-"))]);
  });
  after(async () => {
    await browser.close();
    server.close();
    await rm(out, { recursive: true, force: true });
  });

  it("finds nothing between equal pages, and makes no image", async () => {
    const r = await compared("/mockup", "/mockup", true);
    assert.equal(r.views[0]!.status, "same");
    assert.deepEqual(r.sheets, []);
  });

  it("finds nothing in a faithful build with other markup", async () => {
    const r = await compared("/mockup", "/faithful", false);
    assert.deepEqual(r.findings.filter((f) => f.kind !== "content").map((f) => `${f.what}: ${f.change}`), []);
  });

  it("finds what was changed, and outlines it in one image", async () => {
    const r = await compared("/mockup", "/changed", false);
    const said = r.findings.map((f) => `${f.kind} ${f.what}: ${f.change}`).join("\n");
    for (const expected of [/extra "Added line"/, /size heading "Harvest": 24px → 20px/, /button "Send crates": fill #b9542f → #2f6db9/, /radius box "Harvest.*: radius 12px → 4px/]) assert.match(said, expected);
    assert.equal(r.sheets.length, 1);
    assert.deepEqual(r.sheets[0]!.renders.map((x) => x.is.side), ["mockup", "build"]);
  });

  it("leaves out what it is told to ignore", async () => {
    const r = await compared("/mockup", "/changed", false, ["button", "p", "h1", ".c"]);
    assert.equal(r.findings.filter((f) => f.kind !== "area").length, 0);
    assert.ok(r.views[0]!.ignored > 0);
  });

  it("renders a sheet of exactly the size it says, and each part of a long page once", async () => {
    const { sheets } = await shootSheets(browser, [{ view: view("/long"), is: { page: "long" } }], out, { ...sheet, region: { fullPage: true } });
    const [s] = sheets;
    assert.deepEqual(readImageSize(await readFile(s!.path)), { width: s!.width, height: s!.height });
    assert.equal(s!.renders.reduce((sum, r) => sum + r.area.height, 0), 3000);
    assert.equal(new Set(s!.renders.map((r) => r.area.y)).size, s!.renders.length);
  });

  it("takes one element out of the page, larger", async () => {
    const path = join(out, "button.png");
    const { files } = await shootAreas(browser, [{ subject: { view: view("/mockup"), is: {} }, path }], { element: "button" }, { budget: SIZES.standard });
    assert.equal(files[0]!.scale, 3);
    assert.ok(files[0]!.area.width < 200);
    await assert.rejects(shootAreas(browser, [{ subject: { view: view("/mockup"), is: {} }, path }], { element: ".nope" }, { budget: SIZES.standard }), /Nothing visible matches \.nope/);
  });

  it("reports what went wrong in the page, without control characters", async () => {
    const { sheets } = await shootSheets(browser, [{ view: view("/broken"), is: { page: "broken" } }], out, { ...sheet, region: { fullPage: false } });
    const errors = sheets[0]!.renders[0]!.errors;
    assert.ok(errors.includes("console: [31mno data"), errors.join("\n"));
    assert.ok(errors.some((e) => /missing\.png \(404\)/.test(e)));
  });

  it("gives an address outside the app the theme, and nothing of the app", async () => {
    const external = { theme: "dark" as const, safeArea: { top: 0, right: 0, bottom: 0, left: 0 } };
    await assert.rejects(shootSheets(browser, [{ view: { ...view("/"), url: "http://127.0.0.1:9/", external }, is: {} }], out, { ...sheet, region: { fullPage: false } }), /Can't open http:\/\/127\.0\.0\.1:9\//);
  });
});

describe("cropping to the differences", () => {
  const page = { width: 1180, height: 3000, screen: 738 };
  it("shows a small area with room around it", () => {
    const [clip, ...rest] = windows([{ x: 500, y: 300, w: 100, h: 40 }], page);
    assert.equal(rest.length, 0);
    assert.ok(clip!.width < 600 && clip!.x < 500 && clip!.x + clip!.width > 600 && clip!.y < 300 && clip!.y + clip!.height > 340);
  });
  it("shows two places far apart separately, and stays on the page", () => {
    const clips = windows([{ x: 0, y: 10, w: 100, h: 40 }, { x: 1100, y: 2950, w: 80, h: 40 }], page);
    assert.equal(clips.length, 2);
    for (const c of clips) assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.width <= page.width && c.y + c.height <= page.height);
  });
});
