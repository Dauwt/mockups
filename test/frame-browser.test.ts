/** The frame script in a real page. Skipped when the browser for screenshots isn't installed. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";

const script = await readFile(new URL("../src/server/frame.js", import.meta.url), "utf8");
const HTML = `<style>body{margin:0}.s{height:80px;overflow:auto}.seg{display:inline-block;width:20px;height:9px}.menu{position:fixed;inset:0;background:#fff}[hidden]{display:none}</style>
<button id="a1b2c3d4e5">Go</button><p class="css-9f8a7b active">Same</p><p class="lead">Same</p><p>Same</p>
<div id="bar"><i class="n seg"></i><i class="seg"></i></div><button aria-label="Theme"><svg width="20" height="20"><path d="M0 0h20v20H0z"/></svg></button><button aria-label="Close"><svg width="20" height="20" style="background:#ccc"><path d="M15 15h5v5h-5z"/></svg></button><button id="save"><svg width="20" height="20"><path d="M0 0h20v20H0z"/></svg> Save</button>
<x-card></x-card><div class="s" id="list"></div><div class="menu" hidden><i>Menu</i></div>
<script>customElements.define("x-card",class extends HTMLElement{connectedCallback(){this.attachShadow({mode:"open"}).innerHTML="<div><b>In</b></div>"}});list.innerHTML="<p>r</p>".repeat(20)</script>`;

describe("finding elements in a mockup", { skip: !existsSync(chromium.executablePath()) && "no browser" }, () => {
  let browser: Browser;
  let page: Page;
  before(async () => {
    browser = await chromium.launch();
    page = await browser.newPage();
    // Two origins, as in the app.
    const serve = (url: string, body: string) => page.route(url, (route) => route.fulfill({ contentType: "text/html", body }));
    await serve("http://mockup.test/", `<!doctype html>${HTML}<script>${script}</script>`);
    // Keeps every answer of the frame.
    await serve("http://viewer.test/", `<!doctype html><iframe width="400" height="400" src="http://mockup.test/"></iframe><script>
      answers=[];addEventListener("message",(e)=>answers.push(e.data));ask=(m)=>frames[0].postMessage({frame:"f",...m},"*")</script>`);
    await page.goto("http://viewer.test/");
    await ask({ type: "mk:hello" });
  });
  after(() => browser?.close());

  const ask = (m: object) => page.evaluate((x) => (window as unknown as { ask: (m: object) => void }).ask(x), m);
  const heard = async (type: string, id: number, from = 0) => {
    const find = ([t, i, f]: readonly [string, number, number]) => (window as unknown as { answers: Record<string, unknown>[] }).answers.slice(f).findLast((a) => a.type === t && a.id === i);
    return (await (await page.waitForFunction(find, [type, id, from] as const, { timeout: 3000 })).jsonValue()) as never;
  };
  const inside = () => page.frames()[1]!;
  let next = 1;
  const inspect = async (js: string) => {
    const at = (await inside().evaluate(`(()=>{const r=(${js}).getBoundingClientRect();return {x:r.x+3,y:r.y+3}})()`)) as object;
    const id = next++;
    await ask({ type: "mk:inspect", id, full: true, ...at });
    return ((await heard("mk:element", id)) as { element: { selector: string; hosts: string[]; tag: string; text: string } }).element;
  };

  it("names them by what lasts, and never by a generated name or a momentary class", async () => {
    for (const js of [`document.querySelector("button")`, `document.querySelector("p")`, `document.querySelector(".lead")`, `document.querySelectorAll("p")[2]`]) {
      const { selector } = await inspect(js);
      assert.doesNotMatch(selector, /a1b2|css-|active/);
      assert.ok(await inside().evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length===1&&document.querySelector(${JSON.stringify(selector)})===${js}`), selector);
    }
    assert.equal((await inspect(`document.querySelector(".lead")`)).selector, "p.lead");
  });
  it("doesn't go by classes too short to mean the thing itself", async () => {
    assert.equal((await inspect(`document.querySelector(".n")`)).selector, "#bar > i:nth-of-type(1)");
  });
  it("takes an icon for the button when the button shows nothing else", async () => {
    assert.equal((await inspect(`document.querySelector("[aria-label=Theme] path")`)).tag, "button");
    // Firefox gives the drawing where Chromium gives the shape in it; here the point misses the shape.
    assert.equal((await inspect(`document.querySelector("[aria-label=Close] svg")`)).tag, "button");
    assert.equal((await inspect(`document.querySelector("#save path")`)).tag, "svg");
  });
  it("finds them in shadow DOM", async () => {
    const e = await inspect(`document.querySelector("x-card").shadowRoot.querySelector("b")`);
    assert.equal(e.text, "In");
    assert.equal(e.hosts.length, 1);
  });
  it("follows them, and tells when they go, are covered or aren't the same", async () => {
    const id = next++;
    const item = { hosts: [], at: { x: 0.5, y: 0.5 } };
    const items = [{ ...item, selector: "p.lead", tag: "p", text: "Same" }, { ...item, selector: "body > p:nth-of-type(3)", tag: "p", text: "Other words" }];
    await ask({ type: "mk:track", id, items });
    type Places = { places: ({ box: { y: number }; covered: boolean } | null)[] };
    const first = (await heard("mk:places", id)) as Places;
    assert.equal(first.places[0]!.covered, false);
    assert.equal(first.places[1], null, "a path that finds something else doesn't count");
    const after = async (js: string) => {
      const from = await page.evaluate("answers.length") as number;
      await inside().evaluate(js);
      return ((await heard("mk:places", id, from)) as Places).places[0];
    };
    assert.ok((await after(`document.querySelector("button").style.height="90px"`))!.box.y > first.places[0]!.box.y);
    assert.equal((await after(`document.querySelector(".menu").hidden=false`))!.covered, true);
    assert.equal((await after(`document.querySelector(".lead").remove()`)) ?? null, null);
  });
});
