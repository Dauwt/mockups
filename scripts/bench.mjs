/**
 * How fast the app answers in a real browser, against budgets. Run by hand on a built app (web/AGENTS.md):
 *
 *     node scripts/bench.mjs --url http://localhost:4960 --set shop/web-app --round dashboard/r3
 *
 *   --browser chromium,firefox   --size 1440x900,2560x1440   --slow 1,4 (Chromium only)
 *   --runs 5     repeats of each action; medians are reported
 *   --only text  only actions whose name has this text
 *   --out file   everything measured, as JSON
 *   --headed     in a window, drawn by the graphics card as for the user; without it everything is drawn in software
 *   --gpu        Chromium without a window but with the graphics card
 *
 * It only looks and clicks: nothing is sent, and what it types stays in the browser it started.
 * Times are in milliseconds from the event's own time stamp, so waiting for a busy page counts:
 * - `answer`: until the first frame that shows a response is painted
 * - `there`:  until the new page can be used, for page changes
 * - `done`:   until the result is complete: animations over, mockups loaded
 * - `worst`:  the longest frame meanwhile; `late` is how many frames took over 20 ms
 * - `main`:   time the page's own thread worked (Chromium); `style` is the part for styles and layout
 * - `cpu`:    time all processes of the browser worked, mockups and drawing included (Linux)
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import * as playwright from "playwright-core";

/** The most that is acceptable at normal speed. Navigation includes the server's answer. */
const BUDGET = { answer: 50, worst: 34 };
const NAVIGATION = { answer: 50, worst: 50 };

const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:4800" },
    set: { type: "string" },
    round: { type: "string" },
    browser: { type: "string", default: "chromium,firefox" },
    size: { type: "string", default: "1440x900" },
    slow: { type: "string", default: "1" },
    runs: { type: "string", default: "5" },
    only: { type: "string", default: "" },
    out: { type: "string" },
    gpu: { type: "boolean", default: false },
    headed: { type: "boolean", default: false },
  },
});
if (!args.set || !args.round) {
  console.error("Say what to open: --set <project>/<set> --round <page>/<round>. Several variations and states measure the most.");
  process.exit(1);
}
const list = (text) => text.split(",").filter(Boolean);
const median = (all) => {
  const s = all.filter((n) => n !== null && n !== undefined).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};
const at = (all, part) => [...all].sort((a, b) => a - b)[Math.min(all.length - 1, Math.floor(all.length * part))] ?? 0;
const round = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10);

// In the page --------------------------------------------------------------------

/** Runs before the app. Watches one action from its input event until it is done. */
function harness() {
  if (window.top !== window) return;
  const loaded = new WeakSet();
  document.addEventListener("load", (e) => e.target.localName === "iframe" && loaded.add(e.target), true);
  const long = [];
  try {
    new PerformanceObserver((l) => long.push(...l.getEntries().map((e) => [e.startTime, e.duration]))).observe({ type: "longtask" });
  } catch {
    // Firefox has no long tasks.
  }
  let commits = 0;
  let renders = 0;
  const count = (fiber) => {
    // Components that did work have the first flag; a subtree that was skipped is the same object as before.
    for (let f = fiber; f; f = f.sibling) {
      if ((f.tag === 0 || f.tag === 11 || f.tag === 15) && f.flags & 1) renders++;
      if (!f.alternate || f.child !== f.alternate.child) count(f.child);
    }
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_id, root) {
      commits++;
      if (window.__bench.counting) count(root.current.child);
    },
  };
  let waiting = false;
  const visible = (el) => el && el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
  const tools = {
    $: (s) => document.querySelector(s),
    $$: (s) => [...document.querySelectorAll(s)],
    visible,
    /** What the controls say is on screen. */
    shown: () => [...document.querySelectorAll('nav[aria-label="Variations"] [aria-current], [role=radio][aria-checked=true], [aria-label^="State"], [aria-label^="Devices:"]')].map((e) => e.ariaLabel ?? e.textContent).join(),
    /** Mockups at work on the canvas have loaded. */
    ready: () => [...document.querySelectorAll("[data-canvas-frame] iframe")].every((f) => loaded.has(f)),
    /** Asked on every frame, so it looks at the animations only once they had time to end. */
    still: () => {
      if (document.activeViewTransition || waiting) return false;
      const running = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity);
      if (!running.length) return true;
      waiting = true;
      Promise.allSettled(running.map((a) => a.finished)).then(() => (waiting = false));
      return false;
    },
  };
  window.__bench = {
    counting: false,
    tools,
    watch({ on, seen, there, done, most }) {
      const test = (code) => new Function("t", "was", `with (t) return (${code})`);
      const [isSeen, isThere, isDone] = [test(seen), there && test(there), test(done)];
      const was = { path: location.pathname, search: location.search, html: "", ...window.__bench.before?.() };
      window.__bench.result = new Promise((resolve) => {
        const out = { answer: null, there: null, done: null, frames: [] };
        let start = 0;
        let last = 0;
        [commits, renders] = [0, 0];
        const onInput = (e) => {
          if (start || !e.isTrusted) return;
          start = e.timeStamp;
        };
        for (const name of on) window.addEventListener(name, onInput, true);
        /** After the frame that is being made has been handed over. */
        const painted = (then) => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => then(performance.now());
          port2.postMessage(0);
        };
        const frame = (now) => {
          if (start && now > start) {
            if (last) out.frames.push(now - Math.max(last, start));
            last = now;
            if (isThere && out.there === null && isThere(tools, was)) painted((t) => (out.there = t - start));
            if (out.answer === null && isSeen(tools, was)) painted((t) => (out.answer = t - start));
            else if (out.answer !== null && out.done === null && isDone(tools, was)) painted((t) => (out.done = t - start));
            if (out.done !== null || now - start > most) {
              for (const name of on) window.removeEventListener(name, onInput, true);
              const tasks = long.filter(([s]) => s >= start - 50);
              return resolve({ ...out, commits, renders, long: tasks.map(([, d]) => d) });
            }
          } else last = now;
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    },
  };
}

// Actions --------------------------------------------------------------------------

const [project, set] = args.set.split("/");
const SET = `/${project}/${set}`;
const ROUND = `${SET}/${args.round}`;
const press = (key) => ({ on: ["keydown"], act: (page) => page.keyboard.press(key) });
/** Clicks like a person: the pointer arrives a moment before the press. */
const click = (selector, nth = 0) => ({
  on: ["click"],
  act: async (page) => {
    const el = page.locator(selector).filter({ visible: true }).nth(nth);
    await el.hover();
    await page.waitForTimeout(60);
    return () => page.mouse.down().then(() => page.mouse.up());
  },
});
const SIDEBAR = "[data-sidebar]";
const still = "still()";
const arrived = (test) => ({ seen: `location.pathname !== was.path || $("[data-going]")`, there: `location.pathname !== was.path && (${test})`, done: `location.pathname !== was.path && (${test}) && still()`, budget: NAVIGATION });
const CANVAS = `$("[data-ready] [data-canvas-frame]")`;

/** Each has a way back, which is measured too when it has a name. */
const PLACES = [
  {
    name: "set",
    path: SET,
    actions: [
      { name: "sidebar collapse", ...click('[aria-label="Collapse sidebar"]'), seen: `$("${SIDEBAR}").dataset.sidebar === "rail"`, done: still },
      { name: "sidebar expand", ...click('[aria-label="Expand sidebar"]'), seen: `$("${SIDEBAR}").dataset.sidebar === "open"`, done: still },
      { name: "sidebar by key", ...press("["), seen: `$("${SIDEBAR}").dataset.sidebar === "rail"`, done: still, back: press("[") },
      { name: "menus", each: "button[popovertarget]" },
      { name: "theme", ...click('[aria-label="Light theme"]'), seen: `$("html").dataset.ui === "light"`, done: still },
      { name: "theme back", ...click('[aria-label="Dark theme"]'), seen: `$("html").dataset.ui === "dark"`, done: still },
      { name: "search open", ...press("Control+k"), seen: `$("dialog[open]")`, done: `$("dialog[open] [role=option]") && still()` },
      { name: "search typing", ...press("p"), seen: `$("dialog[open] input").value`, done: `$("dialog[open] mark")`, back: press("Escape") },
      { name: "scrolling", scroll: true },
      { name: "card to round", ...click(`main a[href^="${SET}/"]:has(iframe, img)`, 2), ...arrived(CANVAS) },
      { name: "browser back", on: ["popstate"], act: (page) => page.evaluate(() => history.back()), ...arrived(`location.pathname === "${SET}" && $("main h1")`) },
      { name: "browser forward", on: ["popstate"], act: (page) => page.evaluate(() => history.forward()), ...arrived(CANVAS), back: { act: (page) => page.evaluate(() => history.back()) } },
      { name: "sidebar to spec", ...click(`aside a[href="${SET}/-/spec"]`), ...arrived(`$("main") && location.pathname.endsWith("/spec")`) },
      { name: "sidebar to overview", ...click(`aside a[href="${SET}"]`), ...arrived(`location.pathname === "${SET}" && $("main h1")`) },
      { name: "home", ...click('aside a[href="/"]', 1), ...arrived(`location.pathname === "/" && $("main h1")`), back: { act: (page) => page.goBack() } },
    ],
  },
  {
    name: "home",
    path: "/",
    actions: [
      { name: "sidebar collapse", ...click('[aria-label="Collapse sidebar"]'), seen: `$("${SIDEBAR}").dataset.sidebar === "rail"`, done: still },
      { name: "sidebar expand", ...click('[aria-label="Expand sidebar"]'), seen: `$("${SIDEBAR}").dataset.sidebar === "open"`, done: still },
      { name: "to the set", ...click(`aside a[href="${SET}"]`), ...arrived(`$("main h1")`), back: { act: (page) => page.goBack() } },
    ],
  },
  {
    name: "round",
    path: ROUND,
    actions: [
      { name: "sidebar collapse", ...click('[aria-label="Collapse sidebar"]'), seen: `$("${SIDEBAR}").dataset.sidebar === "rail"`, done: still },
      { name: "sidebar expand", ...click('[aria-label="Expand sidebar"]'), seen: `$("${SIDEBAR}").dataset.sidebar === "open"`, done: still },
      { name: "sheet close", ...click('[aria-label="Hide the review"]'), seen: `$("aside[aria-label=Review]").dataset.open === "false"`, done: still },
      { name: "sheet open", ...click('button:has-text("Review")'), seen: `$("aside[aria-label=Review]").dataset.open === "true"`, done: still },
      { name: "menus", each: "button[popovertarget]" },
      { name: "device", before: click('[aria-label^="Devices:"]'), ...click("[role=dialog]:popover-open button[aria-pressed=false]:has(span)", 1), seen: `shown() !== was.shown`, done: `location.search !== was.search && ready() && still()`, back: { act: (page) => page.keyboard.press("Escape").then(() => page.evaluate(() => history.replaceState(null, "", location.pathname))) } },
      { name: "state", ...click('[aria-label="Next state"]'), seen: `shown() !== was.shown`, done: `location.search !== was.search && ready() && still()` },
      { name: "state by key", ...press("ArrowDown"), seen: `shown() !== was.shown`, done: `location.search !== was.search && ready() && still()` },
      { name: "variation", ...click('nav[aria-label="Variations"] button:not([aria-current])'), seen: `shown() !== was.shown`, done: `location.search !== was.search && ready() && still()` },
      { name: "all variations", ...click("[role=radio]:text-is('All')"), seen: `shown() !== was.shown`, done: `location.search !== was.search && ready() && still()` },
      { name: "one variation", ...click("[role=radio]:text-is('One')"), seen: `shown() !== was.shown`, done: `location.search !== was.search && ready() && still()` },
      { name: "comment mode", ...press("c"), seen: `$('[aria-label="Stop commenting"]')`, done: still, back: press("Escape") },
      { name: "mockup takes over", ...click("[data-canvas-frame] > button"), seen: `$("[data-canvas-frame][data-active]")`, done: `$("[data-canvas-frame][data-open]")`, back: press("Escape") },
      { name: "typing", before: { act: (page) => page.locator("aside[aria-label=Review] textarea").last().focus() }, ...press("a"), seen: `document.activeElement.value !== was.value`, done: `true` },
      { name: "panning", pan: true },
      { name: "zooming", zoom: true },
      { name: "sidebar to page", ...click(`aside a[href^="${SET}/"]:not([href*="/-/"], [aria-current], [href^="${ROUND.replace(/\/[^/]*$/, "")}"])`), ...arrived(CANVAS), back: { act: (page) => page.goBack() } },
    ],
  },
];

// Measuring ---------------------------------------------------------------------------

/** Time every process started by this one has worked, in ms. */
function cpu() {
  try {
    const all = new Map();
    for (const pid of readdirSync("/proc")) {
      if (!/^\d+$/.test(pid)) continue;
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
        const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
        all.set(Number(pid), { parent: Number(f[1]), ms: (Number(f[11]) + Number(f[12])) * 10, kb: Number(f[21]) * 4 });
      } catch {
        // Gone meanwhile.
      }
    }
    const mine = (pid) => pid > 1 && all.has(pid) && (all.get(pid).parent === process.pid || mine(all.get(pid).parent));
    const found = [...all].filter(([pid]) => mine(pid)).map(([, p]) => p);
    return { ms: found.reduce((n, p) => n + p.ms, 0), mb: found.reduce((n, p) => n + p.kb, 0) / 1024 };
  } catch {
    return null;
  }
}

async function run(page, cdp, action) {
  const thread = async () => cdp && Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value * 1000]));
  if (action.before) {
    await (await action.before.act(page))?.();
    await page.waitForTimeout(250);
  }
  const isClick = action.on[0] === "click";
  const then = isClick ? await action.act(page) : () => action.act(page);
  await page.evaluate(({ on, seen, there, done }) => {
    window.__bench.before = () => ({ value: document.activeElement?.value, shown: window.__bench.tools.shown() });
    window.__bench.watch({ on, seen, there, done, most: 4000 });
  }, { on: action.on, seen: action.seen, there: action.there, done: action.done });
  const [before, worked] = [await thread(), cpu()];
  await then();
  const result = await page.evaluate(() => window.__bench.result);
  const [after, spent] = [await thread(), cpu()];
  if (action.back) {
    await (await action.back.act(page))?.();
    await page.waitForTimeout(300);
  }
  return {
    ...result,
    main: after && after.TaskDuration - before.TaskDuration,
    style: after && after.LayoutDuration + after.RecalcStyleDuration - before.LayoutDuration - before.RecalcStyleDuration,
    layouts: after && (after.LayoutCount - before.LayoutCount) / 1000,
    cpu: spent && spent.ms - worked.ms,
  };
}

/** Frames while something keeps moving under the pointer. */
async function moving(page, cdp, move) {
  await page.evaluate(() => {
    const frames = (window.__frames = []);
    let last = 0;
    window.__moving = true;
    const frame = (now) => {
      if (last) frames.push(now - last);
      last = now;
      if (window.__moving) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const thread = async () => cdp && (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value * 1000;
  const [before, worked] = [await thread(), cpu()];
  await move();
  const [after, spent] = [await thread(), cpu()];
  const frames = await page.evaluate(() => ((window.__moving = false), window.__frames));
  return { answer: null, done: null, frames, long: [], main: after === null ? null : after - before, cpu: spent && spent.ms - worked.ms };
}

const MOVES = {
  scroll: async (page) => {
    const { width, height } = page.viewportSize();
    await page.mouse.move(width / 2, height / 2);
    return async () => {
      for (let i = 0; i < 40; i++) {
        await page.mouse.wheel(0, i < 20 ? 90 : -90);
        await page.waitForTimeout(16);
      }
    };
  },
  pan: async (page) => {
    const box = await page.locator("[role=group]:has(> div [data-canvas-frame])").first().boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + 60];
    await page.mouse.move(x, y);
    return async () => {
      await page.mouse.down();
      for (let i = 0; i < 40; i++) await page.mouse.move(x + Math.sin(i / 6) * 160, y + i * 2);
      await page.mouse.up();
      await page.waitForTimeout(250);
    };
  },
  zoom: async (page) => {
    const box = await page.locator("[role=group]:has(> div [data-canvas-frame])").first().boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    return async () => {
      await page.keyboard.down("Control");
      for (let i = 0; i < 40; i++) {
        await page.mouse.wheel(0, i < 20 ? -40 : 40);
        await page.waitForTimeout(16);
      }
      await page.keyboard.up("Control");
      await page.waitForTimeout(250);
      await page.keyboard.press("0");
    };
  },
};

const summary = (runs, budget) => {
  const frames = runs.flatMap((r) => r.frames);
  return {
    answer: round(median(runs.map((r) => r.answer))),
    there: round(median(runs.map((r) => r.there))),
    done: round(median(runs.map((r) => r.done))),
    frame: round(at(frames, 0.5)),
    p95: round(at(frames, 0.95)),
    worst: round(median(runs.map((r) => Math.max(0, ...r.frames)))),
    late: median(runs.map((r) => r.frames.filter((f) => f > 20).length)),
    main: round(median(runs.map((r) => r.main))),
    style: round(median(runs.map((r) => r.style))),
    layouts: median(runs.map((r) => r.layouts)),
    cpu: median(runs.map((r) => r.cpu)),
    long: median(runs.map((r) => r.long?.length)),
    ...(runs[0].renders === undefined ? {} : { commits: median(runs.map((r) => r.commits)), renders: median(runs.map((r) => r.renders)) }),
    budget,
  };
};

async function bench(name, size, slow) {
  const [width, height] = size.split("x").map(Number);
  const browser = await playwright[name].launch(args.headed ? { headless: false, args: name === "chromium" && process.env.WAYLAND_DISPLAY ? ["--ozone-platform=wayland"] : [] } : args.gpu && name === "chromium" ? { args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=vulkan"] } : {});
  const out = {};
  try {
    for (const place of PLACES) {
      const asked = (a) => a && `${place.name}: ${a.name}`.includes(args.only);
      // The second of a pair needs the first.
      const actions = place.actions.filter((a, i, all) => asked(a) || (PAIRS[a.name] === all[i + 1]?.name && asked(all[i + 1])) || (PAIRS[all[i - 1]?.name] === a.name && asked(all[i - 1])));
      if (!actions.length) continue;
      const context = await browser.newContext({ viewport: { width, height } });
      await context.addInitScript(harness);
      const page = await context.newPage();
      const cdp = name === "chromium" ? await context.newCDPSession(page) : null;
      await cdp?.send("Performance.enable");
      await page.goto(args.url + place.path, { waitUntil: "load" });
      await page.waitForTimeout(1500);
      if (!args.only) {
        const quiet = cpu();
        await page.waitForTimeout(2000);
        out[`${place.name}: open and idle`] = { idle: quiet && round((cpu().ms - quiet.ms) / 2), mb: quiet && Math.round(quiet.mb), iframes: await page.locator("iframe").count() };
      }
      if (slow > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: slow });
      const step = async (key, action, budget = BUDGET) => {
        const runs = [];
        for (let i = 0; i <= Number(args.runs); i++) {
          // The first run warms up and counts what React rendered, which takes time itself.
          await page.evaluate((on) => (window.__bench.counting = on), i === 0);
          const move = Object.keys(MOVES).find((k) => action[k]);
          const one = move ? await moving(page, cdp, await MOVES[move](page)) : await run(page, cdp, action);
          await page.waitForTimeout(150);
          if (i === 0) runs.counted = one;
          else runs.push(one);
        }
        out[key] = { ...summary(runs, budget), renders: runs.counted.renders, commits: runs.counted.commits };
        print(key, out[key]);
      };
      // Pairs, such as collapse and expand, only work in turns.
      for (let i = 0; i < actions.length; i++) {
        const action = actions[i];
        const key = `${place.name}: ${action.name}`;
        try {
          if (action.each) {
            const names = await page.locator(action.each).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute("popovertarget")));
            for (const id of names) {
              const target = `document.getElementById(${JSON.stringify(id)})`;
              const label = await page.evaluate((id) => document.getElementById(id).ariaLabel, id);
              await step(`${place.name}: menu ${label}`, { ...click(`[popovertarget="${id}"]`), seen: `${target}.matches(":popover-open")`, done: still, back: press("Escape") });
            }
          } else if (PAIRS[action.name]) {
            const other = actions[i + 1];
            if (other?.name !== PAIRS[action.name]) throw new Error("its counterpart isn't selected");
            i++;
            await pair(page, out, place, action, other, cdp);
          } else await step(key, action, action.budget);
        } catch (err) {
          out[key] = { error: err.message.split("\n")[0] };
          print(key, out[key]);
          await page.goto(args.url + place.path, { waitUntil: "load" }).catch(() => {});
          await page.waitForTimeout(1500);
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  return out;
}

const PAIRS = { "sidebar collapse": "sidebar expand", "sheet close": "sheet open", theme: "theme back", "search open": "search typing", "all variations": "one variation", "card to round": "browser back", "sidebar to spec": "sidebar to overview" };
async function pair(page, out, place, a, b, cdp) {
  const all = [[], []];
  for (let i = 0; i <= Number(args.runs); i++) {
    await page.evaluate((on) => (window.__bench.counting = on), i === 0);
    for (const [n, action] of [a, b].entries()) {
      const one = await run(page, cdp, action);
      await page.waitForTimeout(200);
      if (i === 0) all[n].counted = one;
      else all[n].push(one);
    }
  }
  for (const [n, action] of [a, b].entries()) {
    const key = `${place.name}: ${action.name}`;
    out[key] = { ...summary(all[n], action.budget ?? BUDGET), renders: all[n].counted.renders, commits: all[n].counted.commits };
    print(key, out[key]);
  }
}

const COLUMNS = ["answer", "there", "done", "frame", "p95", "worst", "late", "main", "style", "cpu", "renders"];
let over = 0;
function print(key, r) {
  if (r.error) return console.log(`${key.padEnd(34)} FAILED: ${r.error}`);
  const misses = Object.entries(r.budget).filter(([k, most]) => r[k] > most).map(([k, most]) => `${k} over ${most}`);
  if (misses.length && strict) over++;
  console.log(key.padEnd(34), COLUMNS.map((c) => String(r[c] ?? "·").padStart(8)).join(""), strict && misses.length ? `  ✗ ${misses.join(", ")}` : "");
}
let strict = true;
const all = {};
for (const name of list(args.browser)) {
  for (const size of list(args.size)) {
    for (const slow of name === "chromium" ? list(args.slow).map(Number) : [1]) {
      const title = `${name} ${size}${slow > 1 ? `, CPU ${slow}x slower` : ""}`;
      strict = slow === 1;
      console.log(`\n${title}\n${"".padEnd(34)} ${COLUMNS.map((c) => c.padStart(8)).join("")}`);
      all[title] = await bench(name, size, slow);
      for (const [key, r] of Object.entries(all[title])) if ("idle" in r) console.log(`${key.padEnd(34)} CPU ${r.idle} ms/s, ${r.mb} MB, ${r.iframes} iframes`);
      if (args.out) writeFileSync(args.out, JSON.stringify(all, null, 1));
    }
  }
}
if (over) {
  console.log(`\n${over} over budget. Other work on this computer can cause that: run it again before looking for a reason.`);
  process.exitCode = 1;
}
