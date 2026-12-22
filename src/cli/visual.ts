/** The engine of `shoot --sheet`, `diff` and `check` (CONTRACT.md §9): several pages, one browser, few images. */
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Browser } from "playwright-core";
import { compare, coveringViews, mergeFindings, sortFindings, union, type Finding, type MergedFinding, type PageUnits, type Rect } from "../core/compare.ts";
import { usageError } from "../core/errors.ts";
import { writeAtomic } from "../core/fsutil.ts";
import { fits, layoutSheets, sizeText, type SheetItem, type SheetOptions } from "../core/sheet.ts";
import { drawSheet, PixelTools, type Mark } from "./compose.ts";
import { canStayOpen, notOnPage, pooled, Render, type Clip, type View } from "./render.ts";

/** Around an element taken out of its page. */
const MARGIN = 12;
/** A page longer than this is cut: no image could show it. */
const MAX_HEIGHT = 12_000;

export interface Subject {
  view: View;
  /** What it is, by dimension. */
  is: Record<string, string>;
}

export interface SheetRender {
  label: string;
  is: Record<string, string>;
  /** Where it is in the sheet, in its px. */
  box: { x: number; y: number; width: number; height: number };
  /** Which area of the page it shows, in CSS px. */
  area: Clip;
  scale: number;
  viewport: { width: number; height: number };
  url: string;
  errors: string[];
}

export interface SheetFile {
  path: string;
  width: number;
  height: number;
  scale: number;
  title: string;
  renders: SheetRender[];
}

export type Region = { element: string } | { clip: Clip } | { fullPage: boolean };

const words = (what: string) => what.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 70).replace(/-+$/, "");
/** Names a sheet after what it shows. The same request writes the same file again. */
const fileName = (what: string, key: unknown) => `${words(what) || "sheet"}-${createHash("sha256").update(JSON.stringify(key)).digest("hex").slice(0, 6)}`;
const save = async (dir: string, name: string, image: Buffer) => {
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${name}.png`);
  await writeAtomic(path, image);
  return path;
};

interface Ready {
  subject: Subject;
  render: Render;
  clip: Clip;
  item: SheetItem;
}

async function prepare(browser: Browser, subjects: Subject[], region: Region, notes: string[]): Promise<Ready[]> {
  const missing: string[] = [];
  const landed = new Set<string>();
  const crowded = subjects.length > canStayOpen();
  let many = 0;
  let inPanel = false;
  const ready = await pooled(subjects, async (subject): Promise<Ready | null> => {
    const render = new Render(browser, subject.view);
    const { bodyText, ...page } = await render.measure();
    if (render.landed) landed.add(`The address led to ${render.landed}. Signed-in pages need --storage-state.`);
    const { width, height } = subject.view;
    let clip: Clip = { x: 0, y: 0, width, height };
    let item: SheetItem = { is: subject.is, width, height, bodyText };
    if ("element" in region) {
      const found = await render.find(region.element, MARGIN);
      if (!found) {
        missing.push(Object.values(subject.is).join(" · "));
        await render.close();
        return null;
      }
      many = Math.max(many, found.matches);
      clip = found.clip;
    } else if ("clip" in region) {
      const { x, y } = region.clip;
      if (x >= page.width || y >= page.height) throw usageError(`--clip starts outside the page, which is ${sizeText(page.width, page.height)}`);
      clip = { x, y, width: Math.min(region.clip.width, page.width - x), height: Math.min(region.clip.height, page.height - y) };
    } else if (subject.view.root) {
      const found = await render.find(subject.view.root, 0);
      if (found) clip = found.clip;
    } else if (region.fullPage) {
      const panel = page.height <= height + 1 ? await render.showPanel(MAX_HEIGHT) : null;
      if (panel) inPanel = true;
      clip.height = Math.min(MAX_HEIGHT, panel ?? page.height);
      if (page.height > MAX_HEIGHT) notes.push(`Only the first ${MAX_HEIGHT}px of ${page.height}px are shown.`);
    }
    if ("element" in region || "clip" in region) item = { ...item, area: `area ${sizeText(clip.width, clip.height)} at ${clip.x},${clip.y}` };
    item = { ...item, width: clip.width, height: clip.height, long: clip.height > height };
    if (crowded) await render.close();
    return { subject, render, clip, item };
  });
  const shown = ready.filter((r) => r !== null);
  if (!shown.length && "element" in region) throw notOnPage(region.element);
  notes.push(...landed);
  if (missing.length) notes.push(`Not found on: ${missing.join("; ")}`);
  if (inPanel) notes.push("The content scrolls in a panel, so the screen was made higher to show all of it: heights that follow the screen are larger than on the device.");
  if (many > 1) notes.push(`${many} elements match; the first visible one is shown.`);
  return shown;
}

export async function shootSheets(browser: Browser, subjects: Subject[], outDir: string, o: SheetOptions & { region: Region }): Promise<{ sheets: SheetFile[]; notes: string[] }> {
  const notes: string[] = [];
  const ready = await prepare(browser, subjects, o.region, notes);
  const { sheets, minScale, tooSmall } = layoutSheets(ready.map((r) => r.item), o);
  if (tooSmall) notes.push(`Smaller than text needs to be readable (${Math.round(minScale * 100)}%): use --element, --clip or a larger --size.`);
  if (sheets.length > 1) notes.push(`Split into ${sheets.length} images, so that text stays readable at ${Math.round(Math.min(...sheets.map((s) => s.scale)) * 100)}% or more.`);
  const looks = new Map<string, string>();
  const files = await pooled(sheets, async (sheet, index): Promise<SheetFile> => {
    const clips = sheet.placements.map((p): Clip => {
      const { clip } = ready[p.item]!;
      return { x: clip.x, y: clip.y + p.part.y, width: clip.width, height: p.part.height };
    });
    const images = await pooled(sheet.placements, (p, i) => ready[p.item]!.render.capture(clips[i]!, sheet.scale));
    sheet.placements.forEach((p, i) => {
      const { device, theme } = ready[p.item]!.subject.is;
      if (ready[p.item]!.subject.view.external) looks.set(`${device}|${theme}|${p.part.index}`, images[i]!.toString("base64"));
    });
    const title = sheet.title.join(" ");
    const name = fileName(title.split(/ · (?:in a browser|full screen|page \d|shown at)/)[0]!, [subjects.map((s) => s.view.url), o]);
    const path = await save(outDir, sheets.length > 1 ? `${name}-${index + 1}` : name, await drawSheet(browser, sheet, images));
    return {
      path,
      width: sheet.width,
      height: sheet.height,
      scale: sheet.scale,
      title,
      renders: sheet.placements.map((p, i) => {
        const { subject, render } = ready[p.item]!;
        const { width, height } = subject.view;
        return { label: p.label, is: subject.is, box: { x: Math.round(p.x), y: Math.round(p.y), width: p.width, height: p.height }, area: clips[i]!, scale: sheet.scale, viewport: { width, height }, url: subject.view.url, errors: render.errors };
      }),
    };
  });
  await Promise.all(ready.map((r) => r.render.close()));
  if ([...looks].some(([key, image]) => key.includes("|light|") && looks.get(key.replace("|light|", "|dark|")) === image)) {
    notes.push("Light and dark look the same: this page doesn't follow the system's theme. Put {theme} in the address, or pass a --storage-state with the theme chosen.");
  }
  return { sheets: files, notes };
}

/** One area of each page in its own file. */
export async function shootAreas(browser: Browser, subjects: { subject: Subject; path: string }[], region: Region, o: Pick<SheetOptions, "budget" | "scale">): Promise<{ files: { path: string; scale: number; area: Clip; subject: Subject; errors: string[] }[]; notes: string[] }> {
  const notes: string[] = [];
  const ready = await prepare(browser, subjects.map((s) => s.subject), region, notes);
  const files = await pooled(ready, async ({ subject, render, clip }) => {
    let scale = o.scale ?? 3;
    while (!o.scale && scale > 0.2 && !fits(Math.ceil(clip.width * scale), Math.ceil(clip.height * scale), o.budget)) scale -= 0.05;
    scale = Math.round(scale * 100) / 100;
    const path = subjects.find((s) => s.subject === subject)!.path;
    await mkdir(join(path, ".."), { recursive: true });
    await writeAtomic(path, await render.capture(clip, scale, true));
    await render.close();
    return { path, scale, area: clip, subject, errors: render.errors };
  });
  return { files, notes };
}

// Comparing two sides ---------------------------------------------------------

export interface PairInput {
  is: Record<string, string>;
  a: View;
  /** An address, or an image instead of one. */
  b: View | { image: Buffer };
}

export interface ViewResult {
  is: Record<string, string>;
  status: "same" | "different" | "not-compared";
  reason?: string;
  /** Elements of the first page, how many were found in the second, and how many the second has. */
  elements: { total: number; found: number; other: number } | null;
  findings: Finding[];
  errors: { a: string[]; b: string[] };
  landed?: string;
  notCompared: { a: Record<string, number>; b: Record<string, number> };
  ignored: number;
}

export interface ComparisonResult {
  views: ViewResult[];
  findings: MergedFinding[];
  sheets: SheetFile[];
  notes: string[];
}

const overlap = (area: Rect, rects: Rect[], margin: number): number => {
  let hit = 0;
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 8; j++) {
      const [x, y] = [area.x + ((i + 0.5) / 8) * area.w, area.y + ((j + 0.5) / 8) * area.h];
      if (rects.some((r) => x >= r.x - margin && y >= r.y - margin && x <= r.x + r.w + margin && y <= r.y + r.h + margin)) hit++;
    }
  }
  return hit / 64;
};

/** Areas that look different although no element does: pictures, gradients, and whatever isn't read from the page. */
function unexplained(areas: Rect[], findings: Finding[], page: PageUnits, says: string): Finding[] {
  const known = findings.flatMap((f) => [...f.a, ...f.b]);
  const left = areas.filter((r) => r.w >= 8 && r.h >= 8 && overlap(r, known, 14) < 0.6);
  if (!left.length) return [];
  const nameOf = (r: Rect) => {
    const holds = page.units.filter((u) => u.text && u.x <= r.x + 4 && u.y <= r.y + 4 && u.x + u.w >= r.x + r.w - 4 && u.y + u.h >= r.y + r.h - 4).sort((p, q) => p.w * p.h - q.w * q.h)[0];
    const near = holds ?? page.units.find((u) => u.kind === "text" && overlap(u, [r], 0) > 0.5);
    return near ? `${holds ? "in" : "around"} ${near.role ?? near.kind} "${near.text.slice(0, 40).trimEnd()}${near.text.length > 40 ? "…" : ""}"` : "";
  };
  const place = (r: Rect) => `${r.x},${r.y} (${r.w}×${r.h})`;
  const finding = (what: string, change: string, rects: Rect[]): Finding => ({ kind: "area", what, change, count: rects.length, a: rects, b: rects, selectors: { a: [], b: [] }, inView: true });
  if (left.length <= 2) return left.map((r) => finding(`area ${nameOf(r)}`.trim(), `looks different at ${place(r)}, ${says}`, [r]));
  return [finding(`${left.length} areas`, `look different at ${left.slice(0, 5).map(place).join(", ")}${left.length > 5 ? "…" : ""}, ${says}`, left.slice(0, 8))];
}

/** Parts of a view worth showing: the differences with some room around them, no higher than the screen. */
export function windows(rects: Rect[], page: { width: number; height: number; screen: number }): Clip[] {
  const out: Rect[][] = [];
  for (const r of [...rects].sort((p, q) => p.y - q.y)) {
    const last = out.at(-1);
    if (last && r.y + Math.min(r.h, page.screen / 2) <= union(last).y + page.screen) last.push(r);
    else out.push([r]);
  }
  return out.map((group) => {
    const u = union(group);
    const room = 40;
    let [w, h] = [Math.min(page.width, Math.max(420, u.w + room * 2)), Math.min(page.height, Math.max(260, Math.min(u.h, page.screen) + room * 2))];
    // Nearly all of it is shown whole, so that it is recognised.
    if (w > page.width * 0.7) w = page.width;
    if (w === page.width && h > page.screen * 0.7) h = Math.min(page.height, Math.max(h, page.screen));
    const x = Math.round(Math.min(Math.max(0, u.x + u.w / 2 - w / 2), page.width - w));
    const y = Math.round(Math.min(Math.max(0, h >= page.screen && u.y + u.h <= h ? 0 : u.y - room), page.height - h));
    return { x, y, width: Math.round(w), height: Math.round(h) };
  });
}

export async function compareViews(
  browser: Browser,
  inputs: PairInput[],
  o: { sides: [string, string]; sameMarkup: boolean; tolerance: number; ignore: string[]; outDir: string; sheet: SheetOptions; allViews: boolean; name: string; shared: string },
): Promise<ComparisonResult> {
  const notes: string[] = [];
  const tools = await PixelTools.open(browser);
  const crowded = inputs.length * 2 > canStayOpen();
  const worked = await pooled(
    inputs,
    async (input) => {
      const a = new Render(browser, input.a);
      const image = "image" in input.b ? input.b.image : null;
      const b = "image" in input.b ? null : new Render(browser, input.b);
      const [ma, mb] = await Promise.all([a.measure(), b?.measure()]);
      const [ua, ub] = await Promise.all([a.units(o.ignore), b?.units(o.ignore)]);
      const full = (m: { height: number }, v: View): Clip => ({ x: 0, y: 0, width: v.width, height: Math.min(6000, m.height) });
      const shots = () => Promise.all([a.capture(full(ma, input.a), 1), b ? b.capture(full(mb!, input.a), 1) : image!]);
      let [pa, pb] = await shots();
      const result: ViewResult = { is: input.is, status: "same", elements: null, findings: [], errors: { a: a.errors, b: b?.errors ?? [] }, ...(b?.landed ? { landed: b.landed } : {}), notCompared: { a: ua.notCompared, b: ub?.notCompared ?? {} }, ignored: ua.ignored + (ub?.ignored ?? 0) };
      const looks = () => tools.diff(pa, pb, o.sameMarkup ? { block: 8, threshold: 8 } : { block: 16, threshold: 26, width: input.a.width });
      let pixels = await looks();
      if (ub) {
        const c = compare(ua, ub, { sameMarkup: o.sameMarkup, tolerance: o.tolerance });
        result.elements = { total: c.total, found: c.matched, other: c.other };
        result.findings = c.findings;
      }
      // Only the pixels differ: look again, in case something was still moving.
      if (b && pixels.areas.length && !result.findings.length) {
        [pa, pb] = await shots();
        pixels = await looks();
      }
      // Ignored elements still look different; say nothing about them.
      const left = pixels.same || result.findings.some((f) => f.whole) ? [] : await withoutIgnored(pixels.areas, [a, b], o.ignore);
      result.findings.push(...unexplained(left, result.findings, ua, ub ? "and no element says why" : "compared by its pixels only"));
      sortFindings(result.findings);
      result.status = result.findings.length ? "different" : "same";
      if (crowded || result.status === "same") await Promise.all([a.close(), b?.close()]);
      return { result, a, b, image, imageWidth: pixels.sizes.b.w, height: Math.max(ma.height, mb?.height ?? 0), bodyText: ma.bodyText, look: b ? createHash("sha256").update(pb).digest("hex") : "", backgrounds: [ua.background, ub?.background ?? ""] as const };
    },
  );

  // A build that ignores the theme would differ in every colour. That is one thing to say, not a hundred.
  if (!o.sameMarkup) {
    for (const dark of worked.filter((w) => w.result.is.theme === "dark" && w.look)) {
      const light = worked.find((w) => w !== dark && w.result.is.theme === "light" && Object.entries(w.result.is).every(([k, v]) => k === "theme" || dark.result.is[k] === v));
      if (!light || light.look !== dark.look || light.backgrounds[0] === dark.backgrounds[0]) continue;
      const wrong = light.backgrounds[0] === light.backgrounds[1] || light.result.findings.length <= dark.result.findings.length ? dark : light;
      wrong.result.status = "not-compared";
      wrong.result.reason = "the build looks the same in light and dark, so it doesn't follow the system's theme; put {theme} in the address, or pass a signed-in state with that theme";
      wrong.result.findings = [];
    }
  }

  const views = worked.map((w) => w.result);
  const findings = mergeFindings(views.map((v) => v.findings));
  const shown = o.allViews ? views.flatMap((v, i) => (v.status === "different" ? [i] : [])) : coveringViews(findings);

  // Before and after side by side, cropped to where they differ.
  const items: SheetItem[] = [];
  const parts: { view: number; side: 0 | 1; clip: Clip }[] = [];
  for (const view of shown) {
    const w = worked[view]!;
    const main = findings.filter((f) => f.kind !== "follows" && f.kind !== "content" && f.inView);
    const rects = main.flatMap((f) => f.views.filter((v) => v.view === view).flatMap((v) => [...v.a, ...v.b]));
    const { width, height } = inputs[view]!.a;
    for (const clip of rects.length ? windows(rects, { width, height: w.height, screen: height }).slice(0, 4) : [{ x: 0, y: 0, width, height }]) {
      const whole = clip.width === width && clip.height === height && !clip.x && !clip.y;
      for (const side of [0, 1] as const) {
        items.push({ is: { ...w.result.is, side: o.sides[side] }, width: clip.width, height: clip.height, bodyText: w.bodyText, ...(whole ? {} : { area: `area ${sizeText(clip.width, clip.height)} at ${clip.x},${clip.y}` }) });
        parts.push({ view, side, clip });
      }
    }
  }
  let sheets: SheetFile[] = [];
  if (items.length) {
    const { sheets: laid, tooSmall } = layoutSheets(items, { ...o.sheet, pairs: true, shared: o.shared });
    if (tooSmall) notes.push("Some renders are smaller than text needs to be readable: use a larger --size.");
    if (laid.length > 1) notes.push(`Split into ${laid.length} images, so that text stays readable.`);
    sheets = await pooled(laid, async (sheet, index): Promise<SheetFile> => {
      const images = await pooled(sheet.placements, async (p) => {
        const { view, side, clip } = parts[p.item]!;
        const w = worked[view]!;
        if (side === 1 && !w.b) {
          const k = w.imageWidth / inputs[view]!.a.width;
          return tools.resize(w.image!, { x: clip.x * k, y: clip.y * k, w: clip.width * k, h: clip.height * k }, p.width, p.height);
        }
        return (side ? w.b! : w.a).capture(clip, sheet.scale);
      });
      const marks = sheet.placements.flatMap((p) => marksFor(findings, parts[p.item]!, p, sheet.scale));
      const name = fileName(o.name, [inputs.map((i) => [i.a, "url" in i.b ? i.b.url : "image"]), o.sheet]);
      const path = await save(o.outDir, laid.length > 1 ? `${name}-${index + 1}` : name, await drawSheet(browser, sheet, images, marks));
      return {
        path,
        width: sheet.width,
        height: sheet.height,
        scale: sheet.scale,
        title: sheet.title.join(" "),
        renders: sheet.placements.map((p) => {
          const { view, side, clip } = parts[p.item]!;
          const input = inputs[view]!;
          return { label: p.label, is: items[p.item]!.is, box: { x: Math.round(p.x), y: Math.round(p.y), width: p.width, height: p.height }, area: clip, scale: sheet.scale, viewport: { width: input.a.width, height: input.a.height }, url: side ? ("url" in input.b ? input.b.url : "") : input.a.url, errors: worked[view]!.result.errors[side ? "b" : "a"] };
        }),
      };
    });
  }
  await Promise.all(worked.flatMap((w) => [w.a.close(), w.b?.close()]));
  return { views, findings, sheets, notes };
}

/** Part of a page to show, with numbers on it. */
export interface MarkedPart {
  render: Render;
  is: Record<string, string>;
  clip: Clip;
  bodyText: number;
  /** In CSS px of the page. */
  marks: { number: number; rect: Rect; at?: { x: number; y: number } }[];
}

/** Images of the parts of pages something is said about, with outlines that carry its numbers. */
export async function markedSheets(browser: Browser, parts: MarkedPart[], o: { outDir: string; name: string; sheet: SheetOptions; key?: unknown }): Promise<{ sheets: SheetFile[]; notes: string[] }> {
  if (!parts.length) return { sheets: [], notes: [] };
  const items = parts.map(({ render: { view }, is, clip, bodyText }): SheetItem => {
    const whole = clip.width === view.width && clip.height === view.height && !clip.x && !clip.y;
    return { is, width: clip.width, height: clip.height, bodyText, ...(whole ? {} : { area: `area ${sizeText(clip.width, clip.height)} at ${clip.x},${clip.y}` }) };
  });
  const { sheets, tooSmall } = layoutSheets(items, o.sheet);
  const tools = parts.some((p) => p.render.view.mobile) ? await PixelTools.open(browser) : null;
  const notes = [...(tooSmall ? ["Some renders are smaller than text needs to be readable: use a larger --size."] : []), ...(sheets.length > 1 ? [`Split into ${sheets.length} images, so that text stays readable.`] : [])];
  const files = await pooled(sheets, async (sheet, index): Promise<SheetFile> => {
    const clips = sheet.placements.map((p): Clip => ({ ...parts[p.item]!.clip, y: parts[p.item]!.clip.y + p.part.y, height: p.part.height }));
    const images = await pooled(sheet.placements, async (p, i) => {
      const { render } = parts[p.item]!;
      const { x, y, width, height } = clips[i]!;
      if (!tools || !render.view.mobile) return render.capture(clips[i]!, sheet.scale);
      const { image, scale: k } = await render.screen();
      return tools.resize(image, { x: x * k, y: y * k, w: width * k, h: height * k }, p.width, p.height);
    });
    const marks = sheet.placements.flatMap((p, i) => {
      const [clip, k, within] = [clips[i]!, sheet.scale, { x: p.x, y: p.y, w: p.width, h: p.height }];
      const [left, top] = [(x: number) => p.x + (x - clip.x) * k, (y: number) => p.y + (y - clip.y) * k];
      return parts[p.item]!.marks.map(({ number, rect: r, at }): Mark => ({ number, within, rect: { x: left(r.x), y: top(r.y), w: r.w * k, h: r.h * k }, ...(at ? { at: { x: left(at.x), y: top(at.y) } } : {}) }))
        .filter(({ rect: r }) => r.x < within.x + within.w && r.y < within.y + within.h && r.x + r.w > within.x && r.y + r.h > within.y);
    });
    const name = fileName(o.name, [parts.map((p) => [p.render.view.url, p.is, p.clip]), o.sheet, o.key]);
    return {
      path: await save(o.outDir, sheets.length > 1 ? `${name}-${index + 1}` : name, await drawSheet(browser, sheet, images, marks)),
      width: sheet.width,
      height: sheet.height,
      scale: sheet.scale,
      title: sheet.title.join(" "),
      renders: sheet.placements.map((p, i) => {
        const { render: { view, errors }, is } = parts[p.item]!;
        return { label: p.label, is, box: { x: Math.round(p.x), y: Math.round(p.y), width: p.width, height: p.height }, area: clips[i]!, scale: sheet.scale, viewport: { width: view.width, height: view.height }, url: view.url, errors };
      }),
    };
  });
  return { sheets: files, notes };
}

async function withoutIgnored(areas: Rect[], sides: (Render | null)[], ignore: string[]): Promise<Rect[]> {
  if (!ignore.length || !areas.length) return areas;
  const boxes: Rect[] = [];
  for (const side of sides) if (side) boxes.push(...(await side.boxes(ignore)));
  return areas.filter((r) => overlap(r, boxes, 4) < 0.6);
}

/** The most outlines one finding gets on a render: enough to see what it is about. */
const MAX_MARKS = 8;

function marksFor(findings: MergedFinding[], part: { view: number; side: 0 | 1; clip: Clip }, at: { x: number; y: number; width: number; height: number }, scale: number): Mark[] {
  const within = { x: at.x, y: at.y, w: at.width, h: at.height };
  const marks: Mark[] = [];
  for (const f of findings) {
    if (f.kind === "follows" || f.kind === "content") continue;
    const seen = f.views.find((v) => v.view === part.view);
    if (!seen) continue;
    const place = (r: Rect): Rect => ({ x: at.x + (r.x - part.clip.x) * scale, y: at.y + (r.y - part.clip.y) * scale, w: r.w * scale, h: r.h * scale });
    let rects = part.side ? seen.b : seen.a;
    // A group that moved is one block.
    if ((f.kind === "spacing" || f.kind === "position") && rects.length > 3) rects = [union(rects)];
    const wide = rects.filter((r) => r.w >= 8 && r.h >= 6);
    const drawn = (wide.length ? wide : rects).map(place).filter((r) => r.x < within.x + within.w && r.y < within.y + within.h && r.x + r.w > within.x && r.y + r.h > within.y);
    drawn.slice(0, MAX_MARKS).forEach((rect) => marks.push({ rect, within, dashed: f.kind === "missing" || f.kind === "extra", number: f.id }));
  }
  return marks;
}
