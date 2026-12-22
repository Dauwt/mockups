/** `feedback --sheet` and `wait --sheet` (CONTRACT.md §7): the comments of a version, drawn where the user put them. */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Browser, Page } from "playwright-core";
import { readPlaces, spotOf, tracked, type Place, type Spot } from "../core/comment.ts";
import type { Rect } from "../core/compare.ts";
import type { Comment, Device, ResolvedRound } from "../core/schema.ts";
import { imageTokens, parseSize, type SheetOptions } from "../core/sheet.ts";
import { mockupUrl } from "../core/urls.ts";
import { plural, str, type Values } from "./args.ts";
import { call, type OpenSet } from "./client.ts";
import { launchBrowser, pooled, Render, type Clip, type View } from "./render.ts";
import { markedSheets, type MarkedPart, type SheetFile } from "./visual.ts";

export interface CommentSheet {
  sheets: SheetFile[];
  /** Comments that aren't on an image, and why. */
  notDrawn: { number: number; reason: string }[];
  notes: string[];
}

/** Comments that were made on the same screen. */
export interface Screen {
  at: Comment;
  comments: Comment[];
}
/** One render for what was seen together: also after a little scrolling, when the first screen shows it too. */
export function screensOf(comments: readonly Comment[]): Screen[] {
  const page = (c: Comment) => JSON.stringify([c.variation, c.state, c.file, c.query, c.hash, c.device, c.orientation, c.display, c.theme, c.viewport]);
  const screens: Screen[] = [];
  for (const c of comments) {
    const about = c.area ?? c.box;
    const fits = ({ at }: Screen) =>
      (at.scroll.x === c.scroll.x && at.scroll.y === c.scroll.y) || (about.x >= at.scroll.x && about.y >= at.scroll.y && about.x + about.width <= at.scroll.x + at.viewport.width && about.y + about.height <= at.scroll.y + at.viewport.height);
    const known = screens.find((s) => page(s.at) === page(c) && fits(s));
    if (known) known.comments.push(c);
    else screens.push({ at: c, comments: [c] });
  }
  return screens;
}

/** The part of a screen to show: what the comments are about with its surroundings, or all of it when that is most of it. */
export function around(rects: readonly Rect[], screen: { width: number; height: number }): Clip {
  const room = 80;
  const side = (from: number[], to: number[], size: number, least: number): [number, number] => {
    const [a, b] = [Math.max(0, Math.min(...from) - room), Math.min(size, Math.max(...to) + room)];
    const length = Math.min(size, Math.max(least, b - a));
    if (length > size * 0.7) return [0, size];
    return [Math.round(Math.min(Math.max(0, (a + b - length) / 2), size - length)), Math.round(length)];
  };
  const [x, width] = side(rects.map((r) => r.x), rects.map((r) => r.x + r.w), screen.width, 560);
  const [y, height] = side(rects.map((r) => r.y), rects.map((r) => r.y + r.h), screen.height, 360);
  return { x, y, width, height };
}

const FRAME = join(import.meta.dirname, "..", "server", "frame.js");
/**
 * Asks the page where the elements are with the script the viewer uses for its pins, so both find the same. It only
 * answers a window around it, so it gets one that keeps the answers.
 */
async function placesIn(page: Page, comments: readonly Comment[], reveal: boolean): Promise<{ places: (Place | null)[]; scroll: { x: number; y: number } }> {
  const script = await readFile(FRAME, "utf8");
  const items = JSON.stringify(comments.map(tracked));
  const { answer, scroll } = (await page.evaluate(`(() => {
    const said = [], listeners = [];
    const viewer = { postMessage: (m) => said.push(m) };
    const around = new Proxy({}, { get: (_, key) => {
      if (key === "parent") return viewer;
      if (key === "addEventListener") return (type, run) => { if (type === "message") listeners.push(run); };
      const value = window[key];
      return typeof value === "function" ? value.bind(window) : value;
    } });
    (function (window) { ${script}
    })(around);
    const tell = (data) => listeners.forEach((run) => run({ source: viewer, origin: "null", data: { frame: "sheet", ...data } }));
    tell({ type: "mk:hello" });
    tell({ type: "mk:track", id: 1, items: ${items} });
    if (${reveal}) tell({ type: "mk:reveal", id: 1, index: 0 });
    const answer = said.filter((m) => m.type === "mk:places").at(-1);
    tell({ type: "mk:track", id: 2, items: [] });
    return { answer, scroll: { x: scrollX, y: scrollY } };
  })()`)) as { answer: Record<string, unknown> | undefined; scroll: { x: number; y: number } };
  return { places: (answer && readPlaces(answer, comments.length)?.places) ?? comments.map(() => null), scroll };
}

/** Higher than this, an outline alone doesn't say where in it the user clicked. */
const LARGE = 120;

export async function commentSheet(set: OpenSet, origin: string, round: ResolvedRound, version: number, comments: readonly Comment[], values: Values): Promise<CommentSheet> {
  if (!comments.length) return { sheets: [], notDrawn: [], notes: [] };
  const known: Record<string, Device> = { ...(await call("devices.list", { ref: set.ref })), ...round.deviceDefinitions };
  const folder = `pages/${round.page}/${round.id}/`;
  const viewOf = (at: Comment): View | null => {
    const device = known[at.device];
    if (!device || !at.file.startsWith(folder)) return null;
    const url = mockupUrl({ origin, ref: set.ref, round, version, file: at.file.slice(folder.length), query: at.query, device, orientation: at.orientation, theme: at.theme, display: at.display });
    return {
      url: url + (at.hash ?? ""),
      width: Math.round(at.viewport.width),
      height: Math.round(at.viewport.height),
      dpr: device.dpr,
      prepare: (page) => page.evaluate(({ x, y }) => scrollTo({ left: x, top: y, behavior: "instant" }), at.scroll),
    };
  };
  const browser = await launchBrowser();
  try {
    return await drawComments(browser, comments, viewOf, {
      outDir: str(values, "out") ? resolve(str(values, "out")!) : join(set.dir, ".mockups", "shots", round.page, "comments"),
      name: `comments ${round.page} ${round.id} v${version}`,
      sheet: { budget: parseSize(str(values, "size")), labels: true },
    });
  } finally {
    await browser.close();
  }
}

/** `viewOf` opens the page a comment was made on, as it was then; null when that can't be done. */
export async function drawComments(browser: Browser, comments: readonly Comment[], viewOf: (at: Comment) => View | null, o: { outDir: string; name: string; sheet: SheetOptions }): Promise<CommentSheet> {
  const notDrawn: CommentSheet["notDrawn"] = [];
  const several = new Set(comments.map((c) => c.variation)).size > 1;
  /** Draws a screen, and gives back the comments that were scrolled away inside it. */
  const draw = async (screen: Screen, reveal: boolean): Promise<{ part: MarkedPart | null; away: Comment[] }> => {
    const view = viewOf(screen.at);
    if (!view) {
      for (const c of screen.comments) notDrawn.push({ number: c.number, reason: "its page or device isn't in this version" });
      return { part: null, away: [] };
    }
    const render = new Render(browser, view);
    const { bodyText } = await render.measure();
    const { page } = await render.page();
    const { places, scroll } = await placesIn(page, screen.comments, reveal);
    const away: Comment[] = [];
    const drawn: { c: Comment; spot: Spot }[] = [];
    screen.comments.forEach((c, i) => {
      const spot = spotOf(c, places[i]!);
      if (!places[i]) notDrawn.push({ number: c.number, reason: "its element isn't there when the page is rendered; it may only appear after a click" });
      else if (spot.away && !reveal) away.push(c);
      else if (spot.away) notDrawn.push({ number: c.number, reason: "its element is out of view and can't be scrolled to" });
      else if (spot.lost) notDrawn.push({ number: c.number, reason: "something covers its element when the page is rendered" });
      else drawn.push({ c, spot });
    });
    if (!drawn.length) {
      await render.close();
      return { part: null, away };
    }
    const marks = drawn.map(({ c, spot }) => {
      const b = spot.area ?? spot.box;
      // The part on screen: the rest of a long section isn't in the picture.
      const [x, y] = [Math.max(0, b.x), Math.max(0, b.y)];
      const rect: Rect = { x, y, w: Math.max(1, Math.min(view.width, b.x + b.width) - x), h: Math.max(1, Math.min(view.height, b.y + b.height) - y) };
      return { number: c.number, rect, ...(!spot.area && b.height > LARGE ? { at: spot.tip } : {}) };
    });
    const clip = around(marks.map((m) => m.rect), view);
    const move = <P extends { x: number; y: number }>(p: P): P => ({ ...p, x: p.x + scroll.x, y: p.y + scroll.y });
    const { at } = screen;
    return {
      away,
      part: {
        render,
        bodyText,
        is: { ...(several ? { variation: at.variation } : {}), state: at.state, device: `${at.device} ${at.orientation}`, theme: at.theme, comments: drawn.map(({ c }) => `#${c.number}`).join(", ") },
        clip: move(clip),
        marks: marks.map((m) => ({ ...m, rect: move(m.rect), ...(m.at ? { at: move(m.at) } : {}) })),
      },
    };
  };
  const first = await pooled(screensOf(comments), (s) => draw(s, false));
  // Inside a panel that scrolls by itself: each is brought into view on a page of its own.
  const second = await pooled(first.flatMap((f) => f.away), (c) => draw({ at: c, comments: [c] }, true));
  const parts = [...first, ...second].flatMap((f) => (f.part ? [f.part] : []));
  const { sheets, notes } = await markedSheets(browser, parts, { ...o, key: parts.map((p) => p.marks) });
  await Promise.all(parts.map((p) => p.render.close()));
  return { sheets, notDrawn: notDrawn.sort((a, b) => a.number - b.number), notes };
}

/** To go below the feedback, which has the comments themselves. */
export function commentSheetLines({ sheets, notDrawn, notes }: CommentSheet, any: boolean): string[] {
  if (!any) return ["## Comments on a picture", "", "Nothing to draw: no comments are pinned to this version."];
  return [
    "## Comments on a picture",
    "",
    ...(sheets.length ? [`${plural(sheets.reduce((n, s) => n + s.renders.length, 0), "view")} of the version the user saw. The numbers are the numbers of the comments above.`] : ["None of the comments could be drawn."]),
    ...sheets.map((s) => `- ${s.path} (${s.width}×${s.height}, about ${imageTokens(s.width, s.height).toLocaleString("en-US")} image tokens)`),
    ...notDrawn.map((n) => `- Not drawn: #${n.number}, ${n.reason}.`),
    ...notes.map((n) => `- ${n}`),
  ];
}
