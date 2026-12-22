/**
 * Behaviour that only shows in a real browser with the built app, checked in Firefox and Chromium. Run by hand:
 *
 *     node scripts/check-ui.mjs --url http://localhost:4960 --set shop/web-app --round dashboard/r3 [--library <MOCKUPS_HOME>]
 *
 * It sends no feedback. With `--library` it touches the time of the set's SPEC.md, to cause an event; use a copy.
 */
import assert from "node:assert/strict";
import { utimes } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import * as playwright from "playwright-core";

const { values: args } = parseArgs({ options: { url: { type: "string", default: "http://localhost:4800" }, set: { type: "string" }, round: { type: "string" }, library: { type: "string" }, browser: { type: "string", default: "firefox,chromium" } } });
if (!args.set || !args.round) {
  console.error("Say what to open: --set <project>/<set> --round <page>/<round>.");
  process.exit(1);
}
const SET = `${args.url}/${args.set}`;
const ROUND = `${SET}/${args.round}`;
const until = async (test, what) => {
  for (let i = 0; i < 60; i++) {
    if (await test()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(what);
};
const ui = (page) => page.evaluate(() => document.documentElement.dataset.ui);
const cookie = async (context) => JSON.parse(decodeURIComponent((await context.cookies()).find((c) => c.name === "mockups-settings").value));

const CHECKS = {
  async "changing what a mockup shows leaves the browser's history alone"(context) {
    const page = await context.newPage();
    await page.goto(SET);
    await page.locator(`main a[href^="/${args.set}/"]`).first().waitFor();
    await page.goto(ROUND);
    await page.locator("[data-canvas-frame] iframe").first().waitFor();
    await page.waitForTimeout(1000);
    const before = await page.evaluate(() => history.length);
    const themes = async () => (await Promise.all(page.frames().slice(1).map((f) => f.evaluate(() => new URLSearchParams(location.search).get("theme")).catch(() => null)))).filter(Boolean);
    const first = (await themes())[0];
    for (const turn of [1, 2, 3]) {
      await page.keyboard.press("t");
      const wanted = turn % 2 ? (first === "dark" ? "light" : "dark") : first;
      await until(async () => (await themes()).every((t) => t === wanted), "the mockups follow the theme");
      await page.waitForTimeout(300);
    }
    assert.equal(await page.evaluate(() => history.length), before);
    await page.evaluate(() => history.back()); // Once.
    await until(() => page.url() === SET, "one step back leaves the round");
  },

  async "more tabs than a browser has connections"(context) {
    const tabs = [];
    for (let i = 0; i < 9; i++) {
      const page = await context.newPage();
      await page.goto(SET, { timeout: 5000, waitUntil: "load" });
      tabs.push(page);
    }
    const hears = (page) => page.evaluate(() => void ((window.heard = 0), addEventListener("mockups:inbox", () => window.heard++)));
    const event = async () => {
      if (!args.library) return;
      await Promise.all(tabs.map(hears));
      const now = new Date();
      await utimes(join(args.library, "library", args.set, "SPEC.md"), now, now);
      await until(async () => (await Promise.all(tabs.map((p) => p.evaluate(() => window.heard > 0)))).every(Boolean), "every tab hears of a change");
    };
    await event();
    await tabs.shift().close(); // The one that holds the stream.
    await tabs[0].waitForTimeout(500);
    await event();
  },

  async "two tabs share their settings"(context) {
    const [a, b] = [await context.newPage(), await context.newPage()];
    await Promise.all([a.goto(ROUND), b.goto(ROUND)]);
    await Promise.all([a, b].map((p) => p.locator("[data-canvas-frame] iframe").first().waitFor()));
    const was = await ui(a);
    const other = was === "dark" ? "light" : "dark";
    await a.locator('[aria-label="Light theme"], [aria-label="Dark theme"]').first().click();
    await until(async () => (await ui(b)) === other, "the other tab follows");
    await b.bringToFront();
    await b.keyboard.press("[");
    await until(async () => (await cookie(context)).sidebarOpen === false, "the cookie has the sidebar");
    assert.equal((await cookie(context)).ui, other, "and still the theme of the first tab");
    await until(async () => (await a.locator("[data-sidebar]").getAttribute("data-sidebar")) === "rail", "the first tab follows too");
    for (const page of [a, b]) assert.equal(await page.locator(`[aria-label="${other === "light" ? "Dark" : "Light"} theme"]`).count(), 1, "the control says the same as the page");
  },
};

let failed = 0;
await Promise.all(
  args.browser.split(",").map(async (name) => {
    const browser = await playwright[name].launch();
    for (const [what, check] of Object.entries(CHECKS)) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        await check(context);
        console.log(`✔ ${name}: ${what}`);
      } catch (err) {
        failed++;
        console.log(`✖ ${name}: ${what}\n    ${err.message.split("\n").slice(0, 3).join("\n    ")}`);
      }
      await context.close();
    }
    await browser.close();
  }),
);
process.exitCode = failed ? 1 : 0;
