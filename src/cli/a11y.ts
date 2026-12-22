/** The engine of `mockups a11y` (CONTRACT.md §9): asks each page what it shows, and judges it with core/a11y.ts. */
import type { Browser, Page } from "playwright-core";
import { betterColour, contrast, crowded, goesBack, hex, isSmall, judge, mergeProblems, neededFor, over, ratioText, simulate, VISION, type A11yCheck, type A11yFinding, type Problem, type Rgb, type Sample } from "../core/a11y.ts";
import { colourDistance, fewestViews, type Rect } from "../core/compare.ts";
import type { SheetOptions } from "../core/sheet.ts";
import { PixelTools } from "./compose.ts";
import { pageA11y, type PageA11y, type StopFact, type Where } from "./page-a11y.ts";
import { canStayOpen, pooled, Render, type Clip, type View } from "./render.ts";
import { markedSheets, shootSheets, windows, type MarkedPart, type SheetFile, type Subject } from "./visual.ts";

export interface A11ySubject extends Subject {
  /** People touch this device, so the size of targets matters, and its browser enlarges text without the rest. */
  touch: boolean;
  /** Only contrast depends on the theme, so the rest is checked in one of them. */
  whole: boolean;
}
export interface A11yView {
  is: Record<string, string>;
  /** Which checks ran on it. */
  ran: string[];
  errors: string[];
}
export interface A11yResult {
  views: A11yView[];
  findings: A11yFinding[];
  sheets: SheetFile[];
  vision: SheetFile[];
  /** What nobody could tell from the page. */
  unsure: string[];
  /** Left out on purpose, with how many. */
  leftOut: Record<string, number>;
  notes: string[];
}

/** Longer pages are checked down to here. */
const MAX_HEIGHT = 6000;
const MAX_STOPS = 250;
/** How a page is with its text twice as large. */
export const LARGE = "text at 200%";

/** Calls one of the tools inside the page. */
const tools = async (page: Page) => {
  await page.evaluate(pageA11y);
  const call = <K extends keyof PageA11y>(name: K, ...args: Parameters<PageA11y[K]>): Promise<ReturnType<PageA11y[K]>> =>
    page.evaluate(([n, a]) => {
      const api = (window as unknown as { __mkA11y: Record<string, (...x: unknown[]) => unknown> }).__mkA11y;
      return api[n as string]!(...(a as unknown[]));
    }, [name, args] as const) as Promise<ReturnType<PageA11y[K]>>;
  return call;
};

const px = (n: number) => String(Math.round(n));
const size = (r: Rect) => `${px(r.w)}×${px(r.h)}px`;
const el = ({ selector, name }: Where) => ({ selector, name });
/** Things of one kind are one cause; without a class to go by, each place is its own. */
const kindOf = (w: Where) => (/[.#]/.test(w.shape) ? w.shape : w.selector);
/** The box without what tells one card from the next: of "a.card.blue > div.top", "div.top". */
const boxOf = (selector: string) => selector.split(" > ").at(-1) || "window";
/** Controls next to each other in one place, whatever class each has. */
const placeOf = (w: Where) => `${w.selector.split(" > ").slice(0, -1).join(" > ")} > ${w.shape.split(".")[0]}`;
const problem = (p: Problem): Problem => p;

const by = (selector: string) => (selector ? ` (cut by ${selector})` : " (cut by the edge of the screen)");
const overlap = (v: ReturnType<PageA11y["layout"]>["overlaps"][number], rule: "overlap" | "large-overlap"): Problem => ({ check: "text", rule, cause: kindOf(v.where), value: 1 - v.part, element: el(v.where), rects: [v.rect], problem: `text runs over "${v.other}" by ${px(v.rect.w)}×${px(v.rect.h)}px${rule === "large-overlap" ? " with text at 200%" : ""}`, fix: "let the row grow or wrap instead of a fixed height or position" });

interface Entry {
  is: Record<string, string>;
  render: Render;
  height: number;
  bodyText: number;
  ran: string[];
  problems: Problem[];
}

export async function checkA11y(browser: Browser, subjects: A11ySubject[], o: { checks: readonly A11yCheck[]; colour: boolean; outDir: string; name: string; sheet: SheetOptions }): Promise<A11yResult> {
  const pixels = await PixelTools.open(browser);
  const has = (c: A11yCheck) => o.checks.includes(c);
  const unsure = new Map<string, Set<string>>();
  const tell = (what: string, where = "") => void unsure.set(what, (unsure.get(what) ?? new Set()).add(where));
  const leftOut: Record<string, number> = {};
  const notes = new Set<string>();
  const crowdedOut = subjects.length * 2 > canStayOpen();

  const worked = await pooled(subjects, async (s): Promise<Entry[]> => {
    const jobs: Promise<Entry | null>[] = [base(s)];
    if (s.whole && has("text")) jobs.push(large(s));
    return (await Promise.all(jobs)).filter((e) => e !== null);
  }, 6);
  const entries = worked.flat();

  async function base(s: A11ySubject): Promise<Entry> {
    const render = new Render(browser, s.view);
    const { height, bodyText } = await render.measure();
    const panel = height <= s.view.height + 1 ? await render.showPanel(MAX_HEIGHT) : null;
    const { page, cdp } = await render.page();
    const ask = await tools(page);
    const e: Entry = { is: s.is, render, height: Math.min(MAX_HEIGHT, panel ?? height), bodyText, ran: [], problems: [] };
    if (render.landed) notes.add(`The address led to ${render.landed}. Signed-in pages need --storage-state.`);
    if (height > MAX_HEIGHT) notes.add(`Contrast is checked in the first ${MAX_HEIGHT}px of a page, and some are longer.`);
    if (s.whole && has("text")) {
      e.ran.push("text");
      const layout = await ask("layout");
      for (const t of layout.texts) {
        const partly = t.lost > 0 && t.lost < t.lines;
        if (t.cut === "ellipsis" || t.bleeds || t.seen === 0 || t.seen > 0.92 || !(t.cut || partly)) continue;
        e.problems.push(problem({ check: "text", rule: "cut", cause: boxOf(t.by), value: t.seen, element: el(t), rects: [t.rect], problem: `text cut off: ${Math.round(t.seen * 100)}% of it can be seen${by(t.by)}`, fix: t.cut === "side" ? "let it wrap, or give it more width" : "let the box grow with its text (min-height instead of height)" }));
      }
      for (const v of layout.overlaps) e.problems.push(overlap(v, "overlap"));
    }
    if (has("contrast")) {
      e.ran.push("contrast");
      await colours(e, ask, cdp);
    }
    if (s.whole && has("names")) {
      e.ran.push("names");
      await names(e, ask, cdp);
    }
    if (s.whole && s.touch && has("targets")) {
      e.ran.push("targets");
      const targets = await ask("targets");
      for (const { index, neighbour, gap } of crowded(targets)) {
        const [t, n] = [targets[index]!, targets[neighbour]!];
        e.problems.push(problem({ check: "targets", rule: "target", cause: kindOf(t), value: Math.min(t.rect.w, t.rect.h), element: el(t), rects: [t.rect], problem: `${size(t.rect)} to touch, ${gap < 1 ? "right next to" : `${px(gap)}px from`} ${n.name ? `"${n.name}"` : n.selector}${isSmall(n.rect) ? ` (${size(n.rect)})` : ""}; needs 24×24px, or that much room`, fix: "larger, with padding if it should look the same, or further apart" }));
      }
    }
    if (o.colour && s.whole) {
      e.ran.push("colour");
      await colourOnly(e, ask);
    }
    if (s.whole && has("keyboard")) {
      e.ran.push("keyboard");
      e.problems.push(...(await keyboard(s, panel !== null)));
    }
    const frames = await page.evaluate(() => [...document.querySelectorAll("iframe")].filter((f) => f.getBoundingClientRect().width > 20).length);
    if (frames) tell("what is inside frames");
    if (crowdedOut) await render.close();
    return e;
  }

  async function colours(e: Entry, ask: Awaited<ReturnType<typeof tools>>, cdp: Awaited<ReturnType<Render["page"]>>["cdp"]): Promise<void> {
    const [{ texts, skipped }, parts, tokens] = [await ask("texts"), await ask("parts"), await ask("tokens")];
    for (const [k, n] of Object.entries(skipped)) leftOut[k] = Math.max(leftOut[k] ?? 0, n);
    const area: Clip = { x: 0, y: 0, width: e.render.view.width, height: e.height };
    const shoot = async (how: "bare" | "ink") => {
      await ask("paint", how);
      await cdp.send("Runtime.evaluate", { expression: "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))", awaitPromise: true });
      return e.render.capture(area, 1);
    };
    const bare = await shoot("bare");
    const ink = await shoot("ink");
    await ask("paint", "normal");
    const inset = (r: Rect): Rect => ({ x: r.x + 1, y: r.y + 2, w: Math.max(1, r.w - 2), h: Math.max(1, r.h - 4) });
    const read = await pixels.colours([bare, ink], texts.map((t) => t.lines.map(inset)));
    const named = (c: readonly number[]) => {
      const names = tokens[c.join()];
      return names ? ` (${names.slice(0, 2).join(", ")})` : "";
    };
    texts.forEach((t, i) => {
      const own = [t.colour[0], t.colour[1], t.colour[2]] as Rgb;
      const alpha = t.colour[3] * t.opacity;
      const need = neededFor(t.size, t.weight);
      if (t.unclear) return tell(`contrast of ${t.unclear}`, t.selector);
      const samples = read[i]!.map(({ at, count }): Sample => {
        const [behind, front] = [at[0] as unknown as Rgb, at[1] as unknown as Rgb];
        const expected = over(own, alpha, behind);
        if (t.field) return [expected, behind, count];
        // The browser's own block can be a step off the colour it has in the styles.
        return [front.every((n, k) => Math.abs(n - expected[k]!) <= 4) ? expected : front, behind, count];
      });
      const v = judge(samples, need);
      if (!v || v.is === "fine") return;
      // The block wasn't painted: something is over it, or it isn't there.
      if (!t.field && v.to < 1.05 && contrast(over(own, alpha, v.behind), v.behind) >= 1.3) return;
      if (v.is === "unsure") return tell("contrast that changes along a picture or gradient", t.selector);
      const solid = alpha > 0.99;
      // See-through white that would be enough if it were solid.
      const opaque = !solid && contrast(own, v.behind) >= need;
      const better = opaque ? null : betterColour(solid ? own : v.front, v.behind, need);
      const range = v.to - v.from > 0.3 ? `${ratioText(v.from)} to ${ratioText(v.to)}` : ratioText(v.ratio);
      const front = `${hex(v.front)}${solid ? named(t.colour) : ` (${hex(own)}${named(t.colour)} at ${Math.round(alpha * 100)}%)`}`;
      const extreme = own.every((n) => n > 240) || own.every((n) => n < 20);
      e.problems.push(problem({ check: "contrast", rule: "contrast", cause: opaque && t.dimmed ? `dimmed|${boxOf(t.dimmed)}` : `${hex(own)}|${Math.round(alpha * 20)}|${need}${extreme || !solid ? `|${hex(v.behind)}` : ""}`, value: v.ratio, element: el(t), rects: t.lines, problem: `contrast ${range}, needs ${need}:1: ${front} on ${hex(v.behind)}${named([...v.behind, 1])}, ${Math.round(t.size * 10) / 10}px`, fix: better ? (better.change === "front" ? `text ${better.to}` : `behind it ${better.to}`) : opaque ? `less transparency${t.dimmed ? ` on ${t.dimmed}` : ""}: solid it would have ${ratioText(contrast(own, v.behind))}` : "another pair of colours" }));
    });

    // Around a field and behind an icon, from the picture without them.
    const rings = parts.map((p) => {
      const { x, y, w, h } = p.rect;
      return p.what === "icon" ? [p.rect] : [{ x, y: y - 4, w, h: 2 }, { x, y: y + h + 2, w, h: 2 }, { x: x - 4, y: y + 4, w: 2, h: Math.max(1, h - 8) }, { x: x + w + 2, y: y + 4, w: 2, h: Math.max(1, h - 8) }];
    });
    const around = await pixels.colours([bare], rings);
    parts.forEach((p, i) => {
      const behind = [...around[i]!].sort((a, b) => b.count - a.count)[0]?.at[0] as unknown as Rgb | undefined;
      if (!behind || !p.colours.length) return;
      const seen = p.colours.map((c) => ({ c, looks: over([c[0], c[1], c[2]], c[3] * p.opacity, behind) })).map((c) => ({ ...c, ratio: contrast(c.looks, behind) }));
      const best = seen.sort((a, b) => b.ratio - a.ratio)[0]!;
      if (best.ratio >= 2.95) return;
      const better = betterColour(best.looks, behind, 3);
      const what = p.what === "icon" ? "icon" : "edge of the field";
      e.problems.push(problem({ check: "contrast", rule: "part-contrast", cause: p.what === "icon" ? `icon|${hex(best.looks)}` : `edge|${e.is.theme}`, value: best.ratio, element: el(p), rects: [p.rect], problem: `${what} has contrast ${ratioText(best.ratio)}, needs 3:1: ${hex(best.looks)}${best.c[3] === 1 ? named(best.c) : ""} on ${hex(behind)}`, fix: better ? `${better.change === "front" ? (p.what === "icon" ? "icon" : "edge") : "behind it"} ${better.to}` : "another pair of colours" }));
    });
  }

  async function names(e: Entry, ask: Awaited<ReturnType<typeof tools>>, cdp: Awaited<ReturnType<Render["page"]>>["cdp"]): Promise<void> {
    const CONTROLS = /^(button|link|textbox|searchbox|combobox|listbox|checkbox|radio|switch|slider|spinbutton|tab|menuitem|menuitemcheckbox|menuitemradio|treeitem|option|togglebutton|popupbutton)$/i;
    const FIELDS = /^(textbox|searchbox|combobox|listbox|slider|spinbutton|checkbox|radio|switch)$/i;
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    for (const n of nodes) {
      const role = String(n.role?.value ?? "");
      const image = /^(image|img)$/i.test(role);
      if (n.ignored || String(n.name?.value ?? "").trim() || !n.backendDOMNodeId || !(image || CONTROLS.test(role))) continue;
      const { object } = await cdp.send("DOM.resolveNode", { backendNodeId: n.backendDOMNodeId });
      const { result } = await cdp.send("Runtime.callFunctionOn", { objectId: object.objectId!, returnByValue: true, functionDeclaration: "function(){return this.nodeType===1?window.__mkA11y.describe(this):null}" });
      const d = result.value as ReturnType<PageA11y["describe"]> | null;
      if (!d?.visible || d.hint || (image && (d.inControl || d.drawing))) continue;
      const kind = role.toLowerCase();
      e.problems.push(problem({ check: "names", rule: image ? "image-name" : "control-name", cause: `${kind}|${image ? kindOf(d) : placeOf(d)}`, value: d.hiddenText && !image ? 0 : 1, element: { selector: d.selector, name: d.name || d.hiddenText }, rects: [d.rect], problem: image ? "image without a text alternative" : `${kind} without a name: a screen reader only says "${kind}"`, fix: image ? 'alt="what it shows", or alt="" when it is only decoration' : d.hiddenText ? "its text is hidden here: keep it for screen readers, or aria-label" : FIELDS.test(role) ? "a <label>, or aria-label" : "text, or aria-label" }));
    }
    for (const c of await ask("canvases")) e.problems.push(problem({ check: "names", rule: "image-name", cause: `canvas|${kindOf(c)}`, value: 0, element: el(c), rects: [c.rect], problem: "canvas without a text alternative", fix: 'role="img" and aria-label with what it shows' }));
  }

  /** Goes through the page with Tab, on a page of its own: what gets the focus can change it. */
  async function keyboard(s: A11ySubject, stretch: boolean): Promise<Problem[]> {
    const render = new Render(browser, s.view);
    try {
      if (stretch) await render.showPanel(MAX_HEIGHT);
      const { page } = await render.page();
      await page.addStyleTag({ content: "*{scroll-behavior:auto!important}" }).catch(() => undefined);
      const ask = await tools(page);
      const { expected } = await ask("focusStart");
      // A page can start with the focus somewhere, so it goes round: what comes after the end is the beginning.
      const stops: StopFact[] = [];
      let start: number | null = null;
      let trap: StopFact | null = null;
      let modal = false;
      for (let i = 0, inFrame = 0; i < Math.min(MAX_STOPS, expected * 2 + 20); i++) {
        await page.keyboard.press("Tab");
        const at = await ask("focusAt");
        if (!at) {
          if (start !== null || i > 1 && !stops.length) break;
          start = stops.length;
          continue;
        }
        if (at.shape.startsWith("iframe") && stops.at(-1)?.id === at.id && inFrame++ < 60) continue;
        if (stops.some((x) => x.id === at.id)) {
          modal = at.modal;
          if (start !== null) break;
          if (!modal) trap = at;
          break;
        }
        stops.push(at);
      }
      if (start) stops.unshift(...stops.splice(start));
      if (stops.length >= MAX_STOPS) notes.add(`The keyboard check stopped after ${MAX_STOPS} stops.`);
      const out: Problem[] = [];
      const { unreached, positive } = await ask("focusEnd", stops.map((x) => x.id));
      if (trap && unreached.length) {
        out.push(problem({ check: "keyboard", rule: "trap", cause: kindOf(trap), value: 0, element: el(trap), rects: [trap.rect], problem: `Tab never gets past this, and ${unreached.length} other controls can't be reached`, fix: 'let Tab through; a dialog that keeps the focus needs role="dialog" and aria-modal="true"' }));
      } else if (!modal && stops.length < MAX_STOPS) {
        for (const u of unreached) out.push(problem({ check: "keyboard", rule: "unreachable", cause: `${u.why}|${kindOf(u)}`, value: 0, element: el(u), rects: [u.rect], problem: `can be clicked but not reached with the keyboard: it ${u.why}`, fix: "make it a <button> or <a href>, or put one in it" }));
      }
      const hiddenInput = (x: StopFact) => /^input/.test(x.shape) && x.changed;
      for (const x of stops.filter((x) => !x.visible && !hiddenInput(x))) {
        // Again, with time to come into view.
        await ask("focusOn", x.id, true);
        await page.evaluate(() => new Promise((r) => setTimeout(r, 250)));
        const now = await ask("focusAt");
        await ask("focusOn", x.id, false);
        if (now?.id !== x.id || now.visible) continue;
        out.push(problem({ check: "keyboard", rule: "lost-focus", cause: kindOf(x), value: 0, element: el(x), rects: [], problem: "gets the focus where nobody can see it", fix: "take it out of the way with visibility:hidden, display:none or inert while it isn't shown" }));
      }
      // Nothing in the styles changed. Only when the pixels didn't either is there no sign of the focus.
      const quiet = stops.filter((x) => x.visible && !x.changed && !x.field);
      for (const x of quiet.slice(0, 60)) {
        const rect = await ask("focusOn", x.id, true);
        if (!rect) continue;
        const clip: Clip = { x: Math.max(0, Math.floor(rect.x - 10)), y: Math.max(0, Math.floor(rect.y - 10)), width: Math.ceil(rect.w + 20), height: Math.ceil(Math.min(rect.h, 1500) + 20) };
        const on = await render.capture(clip, 1);
        await ask("focusOn", x.id, false);
        if (!on.equals(await render.capture(clip, 1))) continue;
        out.push(problem({ check: "keyboard", rule: "focus", cause: "focus", value: 0, element: el(x), rects: [rect], problem: "nothing shows when it has the keyboard focus", fix: "an outline on :focus-visible" }));
      }
      for (const p of positive) out.push(problem({ check: "keyboard", rule: "order", cause: "tabindex", value: 0, element: el(p), rects: [p.rect], problem: "tabindex above 0 takes it out of the order of the page", fix: 'tabindex="0", and the place it should have in the HTML' }));
      if (!positive.length) {
        for (const { from, to } of await ask("backwards", stops.filter((x) => x.visible).map((x) => x.id))) {
          if (goesBack(from.rect, to.rect)) out.push(problem({ check: "keyboard", rule: "order", cause: `${from.shape}|${to.shape}`, value: 1, element: el(to), rects: [to.rect], problem: `the focus goes back to it from ${from.name ? `"${from.name}"` : from.selector}, which comes after it on screen`, fix: "the same order in the HTML as on screen" }));
        }
      }
      return out;
    } finally {
      await render.close();
    }
  }

  /** The same page with its text twice as large, the way the browser of that device does it. */
  async function large(s: A11ySubject): Promise<Entry | null> {
    let before: ReturnType<PageA11y["layout"]> | null = null;
    let after: ReturnType<PageA11y["layout"]> | null = null;
    const { width, height } = s.view;
    const view: View = {
      ...s.view,
      ...(s.touch ? { mobile: true } : {}),
      prepare: async (page) => {
        const ask = await tools(page);
        const first = await ask("layout");
        // A phone or tablet enlarges the text alone; a computer zooms, which leaves half as much room.
        if (s.touch) await page.evaluate(() => document.documentElement.style.setProperty("text-size-adjust", "200%", "important"));
        else await page.setViewportSize({ width: Math.round(width / 2), height: Math.round(height / 2) });
        const settle = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        await settle();
        // Only what is on screen can be captured, so a page that scrolls is shown on a higher one.
        const long = await page.evaluate(() => (/hidden|clip/.test(getComputedStyle(document.documentElement).overflowY + getComputedStyle(document.body).overflowY) ? 0 : document.documentElement.scrollHeight - innerHeight));
        if (s.touch && long > 1) {
          await page.setViewportSize({ width, height: Math.min(MAX_HEIGHT, height + long) });
          await settle();
        }
        before ??= first;
        after ??= await ask("layout");
      },
    };
    const render = new Render(browser, view);
    try {
      const { height: full, bodyText } = await render.measure();
      const [was, is] = [before as ReturnType<PageA11y["layout"]> | null, after as ReturnType<PageA11y["layout"]> | null];
      if (!was || !is) return null;
      const e: Entry = { is: { ...s.is, text: LARGE }, render, height: Math.min(MAX_HEIGHT, full), bodyText: s.touch ? bodyText * 2 : bodyText, ran: ["text"], problems: [] };
      const known = new Map(was.texts.map((t) => [t.id, t]));
      // A box that already lets things run off is a picture or a map.
      const open = new Set(was.texts.filter((t) => t.bleeds).map((t) => t.by));
      for (const t of is.texts) {
        const old = known.get(t.id);
        if (!old || old.seen < 0.95 || (t.by && open.has(t.by)) || t.seen > 0.8 || (t.cut === "ellipsis" && t.seen > 0.35)) continue;
        e.problems.push(problem({ check: "text", rule: "large-cut", cause: boxOf(t.by), value: t.seen, element: el(t), rects: [t.rect], problem: t.seen < 0.02 ? `with text at 200% it can't be seen or scrolled to${by(t.by)}` : `with text at 200% only ${Math.round(t.seen * 100)}% of it can be seen${t.cut === "ellipsis" ? ", the rest is shortened to …" : by(t.by)}`, fix: t.cut === "ellipsis" || t.cut === "side" ? "let it wrap, or its row break into two" : t.by ? "let the box grow with its text (min-height instead of height)" : "let this part of the page scroll" }));
      }
      const pair = (v: { a: number; b: number }) => [v.a, v.b].sort((p, q) => p - q).join();
      const old = new Set(was.overlaps.map(pair));
      for (const v of is.overlaps) if (!old.has(pair(v))) e.problems.push(overlap(v, "large-overlap"));
      if (crowdedOut) await render.close();
      return e;
    } catch (err) {
      await render.close();
      if (!/Rendered viewport/.test((err as Error).message)) throw err;
      tell('text at 200% (a page needs <meta name="viewport" content="width=device-width"> for it)');
      return null;
    }
  }

  async function colourOnly(e: Entry, ask: Awaited<ReturnType<typeof tools>>): Promise<void> {
    const { links, dots, chosen } = await ask("colourOnly");
    const solid = (c: readonly number[]) => [c[0], c[1], c[2]] as unknown as Rgb;
    for (const l of links) {
      const ratio = contrast(solid(l.colour), solid(l.around));
      if (ratio >= 3) continue;
      e.problems.push(problem({ check: "colour", rule: "colour-only", cause: `link|${hex(solid(l.colour))}`, value: ratio, element: el(l), rects: [l.rect], problem: `only its colour says it is a link: ${hex(solid(l.colour))} in text of ${hex(solid(l.around))} (${ratioText(ratio)} between them)`, fix: "an underline" }));
    }
    for (const c of chosen) {
      const [a, b] = c.colours.map(solid) as [Rgb, Rgb];
      const ratio = contrast(a, b);
      if (ratio >= 3 || hex(a) === hex(b)) continue;
      e.problems.push(problem({ check: "colour", rule: "colour-only", cause: `chosen|${kindOf(c)}`, value: ratio, element: el(c), rects: [c.rect], problem: `only its colour says it is the chosen one: ${hex(a)}, the others ${hex(b)} (${ratioText(ratio)} between them)`, fix: "a mark, a line or another weight as well" }));
    }
    for (const d of dots) {
      const alike = VISION.flatMap(({ id, name }) => {
        const pairs = d.colours.flatMap((p, i) => d.colours.slice(i + 1).filter((q) => colourDistance(hex(simulate(solid(p.colour), id)), hex(simulate(solid(q.colour), id))) < 0.09).map((q) => `${hex(solid(p.colour))} and ${hex(solid(q.colour))}`));
        return pairs.length ? [`${pairs.slice(0, 2).join(", ")} look alike ${name}`] : [];
      });
      e.problems.push(problem({ check: "colour", rule: "colour-only", cause: `dot|${kindOf(d.where)}`, value: alike.length ? 0 : 2, element: el(d.where), rects: d.colours.map((c) => c.rect), problem: `${d.colours.length} meanings told apart only by colour${alike.length ? `; ${alike.join("; ")}` : ""}`, fix: "a word, a label or another shape for each" }));
    }
  }

  const findings = mergeProblems(entries.map((e) => e.problems));

  // The fewest views with every number, cropped to where the problems are.
  const inPicture = (e: Entry, r: Rect) => r.w > 0 && r.h > 0 && r.x < e.render.view.width && r.x + r.w > 0 && r.y < e.height && r.y + r.h > 0;
  const placed = findings.map((f) => ({ id: f.id, views: f.views.map((v) => ({ view: v.view, rects: v.rects.filter((r) => inPicture(entries[v.view]!, r)) })).filter((v) => v.rects.length) })).filter((f) => f.views.length);
  const shown = fewestViews(placed);
  const parts: MarkedPart[] = shown.flatMap((view) => {
    const e = entries[view]!;
    // Each number once is enough; where it was drawn already it only takes room.
    const marks = placed.flatMap((f) => {
      const first = shown.find((v) => f.views.some((x) => x.view === v));
      return first === view ? spread(f.views.find((v) => v.view === view)!.rects, e.render.view.height).map((rect) => ({ number: f.id, rect })) : [];
    });
    const zoomed = e.is.text && !subjects.find((s) => s.view.url === e.render.view.url)?.touch;
    const [width, screen] = zoomed ? [Math.round(e.render.view.width / 2), Math.round(e.render.view.height / 2)] : [e.render.view.width, e.render.view.height];
    return windows(marks.map((m) => m.rect), { width, height: e.height, screen }).slice(0, 4).map((clip) => ({ render: e.render, is: e.is, clip, bodyText: e.bodyText, marks }));
  });
  const { sheets, notes: said } = await markedSheets(browser, parts, { outDir: o.outDir, name: o.name, sheet: o.sheet, key: findings.map((f) => f.problem) });
  for (const n of said) notes.add(n);

  let vision: SheetFile[] = [];
  if (o.colour) {
    const see = (s: Subject, id: string | null, name: string): Subject => ({
      view: { ...s.view, ...(id ? { prepare: async (page: Page) => void (await (await page.context().newCDPSession(page)).send("Emulation.setEmulatedVisionDeficiency", { type: id as "protanopia" })) } : {}) },
      is: { ...s.is, sight: name },
    });
    const some = subjects.filter((s) => s.whole && s.is.device === subjects[0]!.is.device).slice(0, 10);
    const all = some.flatMap((s) => [see(s, null, "every colour"), ...VISION.map((v) => see(s, v.id, v.name))]);
    vision = (await shootSheets(browser, all, o.outDir, { ...o.sheet, region: { fullPage: false } })).sheets;
    if (some.length < subjects.filter((s) => s.whole).length) notes.add(`The simulated views show ${some.length} of the views: --state and --device choose others.`);
  }
  await Promise.all(entries.map((e) => e.render.close()));
  return { views: entries.map((e) => ({ is: e.is, ran: e.ran, errors: e.render.errors })), findings, sheets, vision, unsure: [...unsure].map(([what, at]) => {
    const places = [...at].filter(Boolean);
    return places.length ? `${what} (${places.slice(0, 2).join(", ")}${places.length > 2 ? ` and ${places.length - 2} more` : ""})` : what;
  }), leftOut, notes: [...notes] };
}

/** The first few places on one screen: more of the same only makes the image larger. */
function spread(rects: Rect[], screen: number): Rect[] {
  const sorted = [...rects].sort((p, q) => p.y - q.y || p.x - q.x);
  return sorted.filter((r) => r.y <= sorted[0]!.y + screen * 0.6).slice(0, 4);
}
