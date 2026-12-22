/** `mockups a11y`: the rules alone, and each one on a small page that breaks it and one that doesn't. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser } from "playwright-core";
import { checkA11y, LARGE } from "../src/cli/a11y.ts";
import { launchBrowser } from "../src/cli/render.ts";
import { betterColour, contrast, crowded, goesBack, judge, mergeProblems, neededFor, ratioText, rgb, simulate, type A11yCheck, type Problem, type Rgb } from "../src/core/a11y.ts";
import { init, updateManifest } from "../src/core/ops.ts";
import { setManifest } from "../src/core/schema.ts";
import { SIZES } from "../src/core/sheet.ts";

const [white, grey, black]: Rgb[] = [[255, 255, 255], [118, 118, 118], [0, 0, 0]];

describe("rules of a11y", () => {
  it("measures contrast as WCAG does, and never rounds it up", () => {
    assert.equal(ratioText(contrast(black!, white!)), "21.0:1");
    assert.ok(contrast(grey!, white!) >= 4.5);
    assert.equal(ratioText(4.4999), "4.4:1");
    assert.deepEqual([neededFor(16, 400), neededFor(24, 400), neededFor(19, 700), neededFor(18, 700)], [4.5, 3, 3, 4.5]);
  });
  it("says it can't tell when only part of a background is too close", () => {
    assert.equal(judge([[white!, black!, 10]], 4.5)!.is, "fine");
    assert.equal(judge([[white!, [230, 230, 230], 10]], 4.5)!.is, "low");
    assert.equal(judge([[white!, black!, 5], [white!, [230, 230, 230], 5]], 4.5)!.is, "unsure");
    assert.equal(judge([], 4.5), null);
  });
  it("offers a colour that is enough, and changes what is behind white text", () => {
    const behind = rgb("#fffefb");
    const text = betterColour(rgb("#8f8a80"), behind, 4.5)!;
    assert.equal(text.change, "front");
    assert.ok(contrast(rgb(text.to), behind) >= 4.5);
    const button = betterColour(white!, rgb("#e07a4f"), 4.5)!;
    assert.equal(button.change, "behind");
    assert.ok(contrast(white!, rgb(button.to)) >= 4.5);
  });
  it("lets a small target be when it has room, is excused, or holds the other one", () => {
    const t = (x: number, w = 16, more = {}) => ({ rect: { x, y: 0, w, h: w }, related: [], exempt: false, ...more });
    assert.deepEqual(crowded([t(0), t(40)]), []);
    assert.deepEqual(crowded([t(0), t(18)]).map((c) => [c.index, c.neighbour, c.gap]), [[0, 1, 2], [1, 0, 2]]);
    assert.deepEqual(crowded([t(0, 24), t(26, 24)]), []);
    assert.deepEqual(crowded([t(0, 16, { exempt: true }), t(18, 16, { exempt: true })]), []);
    assert.deepEqual(crowded([t(0, 16, { related: [1] }), t(0, 100)]), []);
  });
  it("knows which way reading goes", () => {
    const r = (x: number, y: number) => ({ x, y, w: 50, h: 20 });
    assert.equal(goesBack(r(0, 0), r(60, 0)), false);
    assert.equal(goesBack(r(60, 0), r(0, 0)), true);
    assert.equal(goesBack(r(0, 100), r(0, 0)), true);
    assert.equal(goesBack(r(200, 0), r(0, 40)), false, "the next line starts at the left");
  });
  it("makes one finding of one cause, with its worst number", () => {
    const p = (cause: string, value: number, selector: string): Problem => ({ check: "contrast", rule: "contrast", cause, value, problem: `contrast ${value}`, fix: "", element: { selector, name: "" }, rects: [{ x: 0, y: 0, w: 1, h: 1 }] });
    const [first, second, ...rest] = mergeProblems([[p("a", 4, "p"), p("a", 3, "b")], [p("a", 4, "p"), p("b", 2, "i")]]);
    assert.equal(rest.length, 0);
    assert.deepEqual([first!.problem, first!.views.length], ["contrast 2", 1]);
    assert.deepEqual([second!.problem, second!.varies, second!.count, second!.views.length, second!.elements.length], ["contrast 3", true, 2, 2, 2]);
  });
  it("keeps the checks a set turns off, and forgets the option when there are none", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mockups-a11y-set-"));
    const set = await init(join(dir, "set"), { name: "S", devices: [{ device: "ipad-10", orientation: "landscape" }] });
    await updateManifest(set, { a11y: { skip: ["targets", "text"] } });
    assert.deepEqual((await set.loadManifest()).value.a11y, { skip: ["targets", "text"] });
    await updateManifest(set, { name: "T" });
    assert.deepEqual((await set.loadManifest()).value.a11y, { skip: ["targets", "text"] });
    await updateManifest(set, { a11y: { skip: [] } });
    assert.equal("a11y" in (await set.loadManifest()).value, false);
    await rm(dir, { recursive: true, force: true });
  });
  it("can be turned off in the manifest, by checks that exist", () => {
    const manifest = { schema: 1, name: "S", devices: [{ device: "ipad-10", orientation: "landscape" }], pages: [] };
    assert.ok(setManifest.safeParse(manifest).success);
    assert.ok(setManifest.safeParse({ ...manifest, a11y: { skip: ["targets"] } }).success);
    assert.equal(setManifest.safeParse({ ...manifest, a11y: { skip: ["nope"] } }).success, false);
  });
});

const HEAD = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>t</title><style>*{box-sizing:border-box;margin:0}body{font:16px/24px sans-serif;background:#fff;color:#222;padding:10px}button{font:inherit;min-height:40px;padding:0 12px}</style>`;
const PIXEL = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'%3E%3Crect width='60' height='60' fill='%23333'/%3E%3C/svg%3E";
interface Case {
  check: A11yCheck | "colour";
  bad: Record<string, string>;
  /** Nothing at all may be said about these. */
  good: Record<string, string>;
}
/** Pages by the rule they break. A name can go on after a space. */
const CASES: Case[] = [
  {
    check: "contrast",
    bad: {
      contrast: `<p style="color:#999">Faint</p>`,
      "contrast through opacity": `<div style="opacity:.5"><p>Half gone words</p></div>`,
      "contrast on a layer": `<div style="background:#000"><div style="background:rgba(255,255,255,.8)"><p style="color:#fff">Milky</p></div></div>`,
      "contrast on a gradient": `<p style="background:linear-gradient(90deg,#ddd,#eee);color:#fff">White on nearly white</p>`,
      "contrast on an image": `<p style="background:url(&quot;${PIXEL}&quot;);color:#444">Dark on dark</p>`,
      "contrast of a placeholder": `<input aria-label="n" placeholder="Your name" style="border:1px solid #555;height:40px"><style>::placeholder{color:#bbb}</style>`,
      "part-contrast of an icon": `<button aria-label="Close" style="background:#fff;border:0"><svg width="20" height="20"><path d="M2 2L18 18" fill="none" stroke="#ddd" stroke-width="2"/></svg></button>`,
      "part-contrast of a field": `<input aria-label="n" style="border:1px solid #eee;background:#fff;height:40px">`,
    },
    good: {
      dark: `<p>Dark</p><p style="color:#767676">Just enough</p><h1 style="color:#949494">Large</h1>`,
      disabled: `<button disabled style="color:#aaa">Off</button><label style="color:#aaa"><input type="checkbox" disabled> Off</label><p aria-disabled="true" style="color:#bbb">Off</p>`,
      "faded and off": `<div style="opacity:.4;pointer-events:none"><p>Off for now</p></div>`,
      hidden: `<p style="color:#eee;visibility:hidden">Hidden</p><p style="opacity:0;color:#eee">Gone</p><p style="position:absolute;width:1px;height:1px;overflow:hidden;color:#eee">For readers</p>`,
      covered: `<p style="color:#eee">Under</p><div style="position:fixed;inset:0;background:#fff"><p>Over</p></div>`,
      veiled: `<p>Behind a dialog</p><div style="position:fixed;inset:0;background:rgba(255,255,255,.8)"></div>`,
      logo: `<div class="logo" style="color:#ddd">Brand</div>`,
      drawing: `<div class="phone"><p style="color:#ddd">Small screen</p></div><div aria-hidden="true"><p style="color:#ddd">a</p><p style="color:#ddd">b</p></div>`,
      signs: `<p style="color:#ddd">·</p>`,
      gradient: `<p style="background:linear-gradient(#000,#333);color:#fff">White on black</p>`,
      switch: `<style>.s{display:block;width:44px;height:24px;border-radius:12px;background:#eee}.s::after{content:"";display:block;width:20px;height:20px;border-radius:10px;background:#333}</style><i class="s" role="switch" aria-checked="false" aria-label="n" tabindex="0"></i>`,
      segments: `<div role="radiogroup"><button role="radio" style="border:1px solid #eee;background:#fff">Day</button></div>`,
      labelled: `<button style="background:#fff;border:1px solid #eee"><svg width="20" height="20"><path d="M2 2L18 18" stroke="#ddd"/></svg> Save</button>`,
    },
  },
  {
    check: "targets",
    bad: { target: `<div style="display:flex;gap:2px"><button style="width:18px;height:18px;min-height:0;padding:0">a</button><button style="width:18px;height:18px;min-height:0;padding:0">b</button></div>` },
    good: {
      large: `<div style="display:flex;gap:2px"><button style="width:24px;height:24px;min-height:0;padding:0">a</button><button style="width:24px;height:24px;min-height:0;padding:0">b</button></div>`,
      alone: `<button style="width:16px;height:16px;min-height:0;padding:0">a</button>`,
      sentence: `<p style="line-height:18px">Read <a href="#a">one</a> or <a href="#b">two</a> of them<br>and then <a href="#c">three</a></p>`,
      padded: `<style>.x{position:relative;width:16px;height:16px;min-height:0;padding:0;margin:20px 0 0 20px}.x::after{content:"";position:absolute;inset:-14px}</style><button class="x">a</button><button class="x" style="margin-left:30px">b</button>`,
    },
  },
  {
    check: "names",
    bad: {
      "control-name": `<button><svg width="20" height="20"></svg></button>`,
      "control-name of a field": `<input style="height:40px">`,
      "control-name hidden on phones": `<button><svg width="20" height="20"></svg><span style="display:none">Save</span></button>`,
      "image-name": `<img src="${PIXEL}">`,
      "image-name of a chart": `<canvas width="200" height="100"></canvas>`,
    },
    good: {
      named: `<button aria-label="Close"><svg width="20" height="20"></svg></button><button>Save</button><label>Name <input></label><input placeholder="Search"><label><svg width="9" height="9"></svg><input placeholder="Search"></label>`,
      decoration: `<img src="${PIXEL}" alt=""><svg width="40" height="40"><circle r="9"/></svg><button><img src="${PIXEL}" alt="">Save</button><canvas width="200" height="100" aria-hidden="true"></canvas>`,
      hidden: `<button style="display:none"></button><div inert><button></button></div>`,
    },
  },
  {
    check: "text",
    bad: {
      cut: `<div style="width:60px;overflow:hidden;white-space:nowrap">Several words in a row</div>`,
      "cut across": `<div style="height:12px;overflow:hidden">Half a line</div>`,
      overlap: `<div style="position:relative;height:30px"><p style="position:absolute">First words</p><p style="position:absolute;left:20px;top:4px">Second words</p></div>`,
      "large-cut": `<div style="height:26px;overflow:hidden">Fits only once</div>`,
      "large-overlap": `<div style="position:relative;height:60px"><p style="position:absolute;top:0">First line</p><p style="position:absolute;top:20px">Second line</p></div>`,
    },
    good: {
      plain: `<p>Some words that wrap when there is less room for them than they need</p>`,
      shortened: `<div style="width:120px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Shortened with dots</div>`,
      scrolls: `<div style="height:40px;overflow:auto"><p>One</p><p>Two</p><p>Three</p></div>`,
      "a card that runs off": `<div style="width:200px;overflow:hidden"><div style="display:flex;gap:8px"><p style="flex:0 0 150px;background:#eee">One card</p><p style="flex:0 0 150px;background:#eee;white-space:nowrap">Another card here</p></div></div>`,
      closed: `<div style="height:0;overflow:hidden">Closed for now</div>`,
    },
  },
  {
    check: "keyboard",
    bad: {
      unreachable: `<button>Real</button><div style="cursor:pointer" onclick="1">Fake</div>`,
      "unreachable by style": `<button>Real</button><div style="cursor:pointer">Looks like one</div>`,
      focus: `<style>button{outline:none}</style><button>Quiet</button>`,
      order: `<button tabindex="3">Later</button><button>First</button>`,
      "order on screen": `<div style="display:flex;flex-direction:row-reverse"><button>Right</button><button>Left</button></div>`,
      trap: `<button>Before</button><button id="t">Trap</button><button>After</button><script>t.onkeydown=(e)=>{if(e.key==="Tab")e.preventDefault()}</script>`,
      "lost-focus": `<button>Seen</button><button style="position:fixed;left:-500px">Off screen</button>`,
    },
    good: {
      plain: `<button>One</button><a href="#a">Two</a><input aria-label="n"><label><input type="checkbox"> Three</label>`,
      ring: `<style>button{outline:none}button:focus-visible{box-shadow:0 0 0 3px #00f}</style><button>Ring</button>`,
      "ring around": `<style>input{position:absolute;opacity:0;width:20px;height:20px}input:focus-visible+i{outline:2px solid #00f}i{display:inline-block;width:20px;height:20px;border:1px solid}</style><label><input type="checkbox"><i></i> Custom</label>`,
      tabs: `<div role="tablist"><button role="tab" tabindex="0">A</button><button role="tab" tabindex="-1">B</button></div>`,
      radios: `<label><input type="radio" name="r" checked> A</label><label><input type="radio" name="r"> B</label>`,
      card: `<div style="cursor:pointer"><a href="#a">Card</a> with more words</div>`,
      dialog: `<button>Behind</button><dialog id="d"><button>Yes</button><button>No</button></dialog><script>d.showModal()</script>`,
      disabled: `<button>On</button><button disabled>Off</button>`,
      veil: `<button>On</button><div style="position:fixed;inset:80px 0 0;background:rgba(0,0,0,.3);cursor:pointer"></div>`,
    },
  },
  {
    check: "colour",
    bad: {
      "colour-only link": `<p>Words around a <a href="#a" style="color:#5a3a22;text-decoration:none">quiet link</a> in a sentence</p>`,
      "colour-only dots": `<style>.dot{display:block;width:10px;height:10px;border-radius:5px;margin:9px}</style><i class="dot" style="background:#c0392b"></i><i class="dot" style="background:#6f8f2a"></i>`,
      "colour-only choice": `<div role="tablist"><button role="tab" aria-selected="true" style="color:#7a2b2b">A</button><button role="tab" style="color:#2b5a2b">B</button></div>`,
    },
    good: {
      underlined: `<p>Words around a <a href="#a" style="color:#5a3a22">clear link</a> in a sentence</p>`,
      "dots with words": `<style>.dot{display:inline-block;width:10px;height:10px;border-radius:5px}</style><p><i class="dot" style="background:#c0392b"></i> Late</p><p><i class="dot" style="background:#6f8f2a"></i> Done</p>`,
      "choice with a line": `<div role="tablist"><button role="tab" aria-selected="true" style="color:#7a2b2b;font-weight:700">A</button><button role="tab" style="color:#2b5a2b">B</button></div>`,
    },
  },
];

const available = existsSync(chromium.executablePath());

describe("a11y on real pages", { skip: available ? false : "Chromium isn't installed", concurrency: 6 }, () => {
  let server: Server;
  let browser: Browser;
  let out: string;
  let at = "";
  const pages = new Map<string, string>();
  before(async () => {
    server = createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(HEAD + (pages.get(req.url!.slice(1).split("?")[0]!) ?? ""));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    [browser, out] = await Promise.all([launchBrowser(), mkdtemp(join(tmpdir(), "mockups-a11y-"))]);
  });
  after(async () => {
    await browser?.close();
    server?.close();
    await rm(out, { recursive: true, force: true });
  });
  let next = 0;
  const run = (html: string, check: A11yCheck | "colour" | null, o: { touch?: boolean } = {}) => {
    const id = `p${next++}`;
    pages.set(id, html);
    return checkA11y(browser, [{ view: { url: `${at}/${id}`, width: 400, height: 600, dpr: 1 }, is: { state: "main", device: "test", theme: "light" }, touch: o.touch ?? true, whole: true }], { checks: check && check !== "colour" ? [check] : [], colour: check === "colour", outDir: out, name: id, sheet: { budget: SIZES.standard, labels: true } });
  };

  for (const { check, bad, good } of CASES) {
    for (const [name, html] of Object.entries(bad)) {
      it(`${check}: finds ${name}`, async () => {
        const { findings, sheets } = await run(html, check);
        assert.ok(findings.some((f) => f.rule === name.split(" ")[0]), JSON.stringify(findings.map((f) => [f.rule, f.problem])));
        if (findings.some((f) => f.views.some((v) => v.rects.length))) assert.equal(sheets.length, 1);
      });
    }
    for (const [name, html] of Object.entries(good)) {
      it(`${check}: says nothing about ${name}`, async () => {
        const { findings, sheets } = await run(html, check);
        assert.deepEqual(findings.map((f) => `${f.rule}: ${f.problem} ${f.elements[0]?.selector}`), []);
        assert.equal(sheets.length, 0);
      });
    }
  }

  it("gives the numbers, the variable behind a colour and one that is enough", async () => {
    const { findings } = await run(`<style>:root{--faint:#999}</style><p style="color:var(--faint)">Faint</p>`, "contrast");
    assert.match(findings[0]!.problem, /^contrast 2\.8:1, needs 4\.5:1: #999999 \(--faint\) on #ffffff, 16px$/);
    assert.match(findings[0]!.fix, /^text #7\d7\d7\d$/);
  });
  it("blames what fades a block, once", async () => {
    const { findings } = await run(`<div class="done" style="opacity:.5"><p>Ink</p><p style="color:#345">Blue</p><p style="color:#543">Brown</p></div>`, "contrast");
    assert.equal(findings.length, 1);
    assert.match(findings[0]!.fix, /^less transparency on div\.done: solid it would have \d+\.\d:1$/);
  });
  it("doesn't guess where it can't tell, and says where that was", async () => {
    const { findings, unsure } = await run(`<h1 class="over" style="background:linear-gradient(90deg,#fff,#000);color:#fff">White on a gradient</h1><p class="fill" style="background:linear-gradient(#aaa,#bbb);-webkit-background-clip:text;color:transparent">Filled</p>`, "contrast");
    assert.deepEqual(findings, []);
    assert.match(unsure.join("\n"), /picture or gradient \(h1\.over\)/);
    assert.match(unsure.join("\n"), /filled with a gradient \(p\.fill\)/);
  });
  it("enlarges only the text on a touch screen, and zooms on a computer", async () => {
    const html = `<div style="height:30px;overflow:hidden">Fits only once</div>`;
    const touch = await run(html, "text");
    assert.equal(touch.findings[0]?.rule, "large-cut");
    assert.ok(touch.views.some((v) => v.is.text === LARGE));
    assert.deepEqual((await run(html, "text", { touch: false })).findings, []);
  });
  it("shows the enlarged text where the marks are, also when the page gets wider than the screen", async () => {
    for (const wide of ["", `<div style="width:900px;height:10px"></div>`]) {
      const { findings, sheets } = await run(`${wide}<div class="b" style="margin-top:80px;width:200px;height:26px;overflow:hidden;background:#0000ff;color:#fff">Fits only once</div>`, "text");
      const f = findings.find((x) => x.rule === "large-cut")!;
      const [r] = sheets[0]!.renders;
      const rect = f.views[0]!.rects[0]!;
      const page = await browser.newPage();
      const px = await page.evaluate(async ([data, x, y]) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        return [...ctx.getImageData(x as number, y as number, 1, 1).data].slice(0, 3);
      }, [(await readFile(sheets[0]!.path)).toString("base64"), Math.round(r!.box.x + (rect.x + rect.w - 8 - r!.area.x) * r!.scale), Math.round(r!.box.y + (rect.y + rect.h / 2 - r!.area.y) * r!.scale)] as const);
      await page.close();
      assert.ok(px[2]! > 200 && px[0]! < 80, `${wide ? "wide" : "plain"}: ${px}`);
    }
  });
  it("doesn't look at targets where nobody touches", async () => {
    assert.deepEqual((await run(CASES[1]!.bad.target!, "targets", { touch: false })).findings, []);
  });
  it("shows simulated views only when asked", async () => {
    const html = `<p>Words</p>`;
    const plain = await run(html, "contrast");
    assert.deepEqual([plain.vision, /colou?r/i.test(JSON.stringify([plain.notes, plain.unsure]))], [[], false]);
    const { vision } = await run(html, "colour");
    assert.equal(vision.flatMap((s) => s.renders).length, 4);
  });
  it("simulates as Chromium does", async () => {
    const context = await browser.newContext({ viewport: { width: 20, height: 20 } });
    const page = await context.newPage();
    await page.setContent(`<body style="margin:0;background:#c0392b">`);
    const cdp = await context.newCDPSession(page);
    for (const type of ["protanopia", "deuteranopia", "tritanopia"] as const) {
      await cdp.send("Emulation.setEmulatedVisionDeficiency", { type });
      const shot = (await page.screenshot()).toString("base64");
      const seen = await page.evaluate(async (data) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const ctx = new OffscreenCanvas(1, 1).getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
      }, shot);
      const own = simulate(rgb("#c0392b"), type);
      assert.ok(own.every((n, i) => Math.abs(n - seen[i]!) <= 6), `${type}: ${own.map(Math.round)} and ${seen}`);
    }
    await context.close();
  });
});
