/**
 * Arranges several renders in one image for a vision model (CONTRACT.md §9). Only sizes and words: nothing here draws,
 * so the rules can be tested without a browser.
 */
import { usageError } from "./errors.ts";

/** The largest image a sheet may be: its sides, and how many patches it may cost. */
export interface Budget {
  width: number;
  height: number;
  /** Side of the square a model reads at once, and how many of them an image may have. */
  patch: number;
  patches: number;
}

/**
 * Limits above which a model scales the image down again (sources in CONTRACT.md §9). `standard` is inside the limits of
 * every current model; `large` uses all that Claude's high-resolution models take, `small` what the older ones do.
 */
export const SIZES: Record<"small" | "standard" | "large", Budget> = {
  small: { width: 1568, height: 1568, patch: 28, patches: 1568 },
  standard: { width: 2000, height: 2000, patch: 32, patches: 2500 },
  large: { width: 2576, height: 2576, patch: 28, patches: 4784 },
};

export function parseSize(value: string | undefined): Budget {
  if (value === undefined) return SIZES.standard;
  if (Object.hasOwn(SIZES, value)) return SIZES[value as keyof typeof SIZES];
  const [, w, h] = /^(\d{3,4})x(\d{3,4})$/.exec(value) ?? [];
  if (!w || !h) throw usageError("--size must be small, standard, large or <width>x<height>, such as 1600x1200");
  return { width: Number(w), height: Number(h), patch: 32, patches: Infinity };
}

export const fits = (w: number, h: number, b: Budget): boolean => w <= b.width && h <= b.height && Math.ceil(w / b.patch) * Math.ceil(h / b.patch) <= b.patches;

/** What an image costs a Claude model; the others are close. */
export const imageTokens = (w: number, h: number): number => Math.ceil(w / 28) * Math.ceil(h / 28);

/** Text smaller than this in the image can't be read reliably. */
const READABLE = 7.5;
/** The smallest scale at which a page's body text can still be read. */
export const readableScale = (bodyText: number): number => Math.min(0.65, Math.max(0.45, READABLE / bodyText));

export interface SheetItem {
  /** What it is, by dimension: device, state, theme… in the order they are read. */
  is: Record<string, string>;
  /** Size of the captured area, in CSS px. */
  width: number;
  height: number;
  /** The page is longer than the screen, so it can be cut into columns. */
  long?: boolean;
  bodyText?: number;
  /** Said instead of the size, when this is only an area of a page. */
  area?: string;
}

export interface Placement {
  item: number;
  /** Which part of the item, in CSS px from its top. */
  part: { index: number; of: number; y: number; height: number };
  x: number;
  y: number;
  width: number;
  height: number;
  /** Words above the render: what differs in bold, then details. */
  label: string;
  caption: { text: string; strong: boolean }[];
}

export interface Sheet {
  width: number;
  height: number;
  scale: number;
  title: string[];
  placements: Placement[];
}

export interface SheetOptions {
  budget: Budget;
  minScale?: number;
  maxScale?: number;
  /** Exactly this scale, splitting as needed. */
  scale?: number;
  columns?: number;
  labels: boolean;
  /** Said once in the title, after what all renders share. */
  shared?: string;
  /** Items that must stay side by side: before and after. */
  pairs?: boolean;
}

export const GAP = 14;
export const MARGIN = 12;
export const LINE = 17;
export const TITLE_LINE = 21;
const CAPTION_CHAR = 7.4;
const TITLE_CHAR = 8.4;

export const px = (n: number): string => String(Math.round(n * 10) / 10);
export const sizeText = (w: number, h: number): string => `${px(w)}×${px(h)}`;
export const percent = (scale: number): string => `${Math.round(scale * 100)}%`;

/** Breaks words into lines, at " · " when it can. */
export function wrap(text: string, width: number, char: number): string[] {
  const max = Math.max(8, Math.floor(width / char));
  const lines: string[] = [];
  let line = "";
  for (const part of text.split(/(?<= · )|(?<= )/)) {
    let rest = part;
    if (line && (line + rest).trimEnd().length > max) {
      lines.push(line.trimEnd().replace(/ ·$/, ""));
      line = "";
    }
    while (rest.trimEnd().length > max) {
      lines.push(rest.slice(0, max));
      rest = rest.slice(max);
    }
    line += rest;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

/** Dimensions that aren't the same for every item, and the values of the ones that are. */
export function dimensions(items: readonly SheetItem[]): { varying: string[]; shared: string[] } {
  const keys = [...new Set(items.flatMap((i) => Object.keys(i.is)))];
  const varying = keys.filter((k) => new Set(items.map((i) => i.is[k])).size > 1);
  return { varying, shared: keys.filter((k) => !varying.includes(k) && items[0]?.is[k]).map((k) => items[0]!.is[k]!) };
}

interface Cell {
  item: number;
  part: Placement["part"];
  width: number;
  height: number;
  label: string;
  caption: Placement["caption"];
}

interface Arranged {
  at: { x: number; y: number }[];
  width: number;
  height: number;
}

const captionOf = (c: Cell) => (c.caption.length ? c.caption.length * LINE + 3 : 0);
const outer = (c: Cell) => ({ w: c.width, h: c.height + captionOf(c) });
/** Renders next to each other start at the same height, whatever their captions take. */
function line(cells: Cell[]): { drop: number[]; height: number } {
  const most = Math.max(...cells.map(captionOf));
  return { drop: cells.map((c) => most - captionOf(c)), height: most + Math.max(...cells.map((c) => c.height)) };
}

/** Rows from left to right, in order. */
function flow(cells: Cell[], limit: number, columns?: number, together = 1): Arranged {
  const rows: Cell[][] = [];
  let x = 0;
  for (let i = 0; i < cells.length; i += together) {
    const group = cells.slice(i, i + together);
    const w = group.reduce((sum, c) => sum + c.width + GAP, 0);
    const row = rows.at(-1);
    if (row && (columns ? row.length < columns : x + w - GAP <= limit)) row.push(...group);
    else {
      rows.push([...group]);
      x = 0;
    }
    x += w;
  }
  const at: Arranged["at"] = [];
  let [y, width] = [0, 0];
  for (const row of rows) {
    const { drop, height } = line(row);
    let left = 0;
    row.forEach((c, i) => {
      at.push({ x: left, y: y + drop[i]! });
      left += c.width + GAP;
    });
    width = Math.max(width, left - GAP);
    y += height + GAP;
  }
  return { at, width, height: y - GAP };
}

/** Each render in the highest free place, then the leftmost: phones go on top of each other next to a tablet. */
function pack(cells: Cell[], limit: number): Arranged {
  const at: Arranged["at"] = [];
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  let [width, height] = [0, 0];
  for (const c of cells) {
    const { w, h } = outer(c);
    const xs = [0, ...placed.map((p) => p.x + p.w + GAP)].filter((x) => x + w <= limit || x === 0);
    let best = { x: 0, y: Infinity };
    for (const x of xs) {
      const beside = placed.filter((p) => p.x < x + w + GAP && p.x + p.w + GAP > x);
      for (const y of [0, ...beside.map((p) => p.y + p.h + GAP)]) {
        if (y > best.y || (y === best.y && x >= best.x)) continue;
        if (beside.every((p) => p.y >= y + h + GAP || p.y + p.h + GAP <= y)) best = { x, y };
      }
    }
    at.push(best);
    placed.push({ ...best, w, h });
    [width, height] = [Math.max(width, best.x + w), Math.max(height, best.y + h)];
  }
  return { at, width, height };
}

/** The same, starting with the highest, which leaves fewer holes. */
function packTallest(cells: Cell[], limit: number): Arranged {
  const order = cells.map((_, i) => i).sort((p, q) => outer(cells[q]!).h - outer(cells[p]!).h || p - q);
  const packed = pack(order.map((i) => cells[i]!), limit);
  return { ...packed, at: cells.map((_, i) => packed.at[order.indexOf(i)]!) };
}

/** Columns follow one dimension and rows the others. */
function grid(cells: Cell[], items: readonly SheetItem[], varying: string[], across: string): Arranged | null {
  const columnOf = (c: Cell) => items[c.item]!.is[across] ?? "";
  const rowOf = (c: Cell) => varying.filter((d) => d !== across).map((d) => items[c.item]!.is[d]).join("|");
  const columns = [...new Set(cells.map(columnOf))];
  const rows = [...new Set(cells.map(rowOf))];
  if (cells.length < columns.length * rows.length * 0.7) return null;
  // Two areas of the same page would be in the same place.
  if (new Set(cells.map((c) => `${columnOf(c)}|${rowOf(c)}`)).size < cells.length) return null;
  const widths = columns.map((k) => Math.max(...cells.filter((c) => columnOf(c) === k).map((c) => outer(c).w)));
  const lines = rows.map((k) => cells.filter((c) => rowOf(c) === k)).map((row) => ({ row, ...line(row) }));
  const heights = lines.map((l) => l.height);
  const dropOf = (c: Cell) => lines[rows.indexOf(rowOf(c))]!.drop[lines[rows.indexOf(rowOf(c))]!.row.indexOf(c)]!;
  const start = (sizes: number[], i: number) => sizes.slice(0, i).reduce((sum, n) => sum + n + GAP, 0);
  return {
    at: cells.map((c) => ({ x: start(widths, columns.indexOf(columnOf(c))), y: start(heights, rows.indexOf(rowOf(c))) + dropOf(c) })),
    width: start(widths, widths.length) - GAP,
    height: start(heights, heights.length) - GAP,
  };
}

/** One sheet with these items at the largest scale that fits, or null when that is below `min`. */
function arrange(items: readonly SheetItem[], indices: number[], o: SheetOptions, min: number, max: number): Sheet | null {
  const chosen = indices.map((i) => items[i]!);
  const { varying, shared } = dimensions(chosen);
  const sizeOf = (i: SheetItem) => i.area ?? sizeText(i.width, i.height);
  const sizes = new Set(chosen.map(sizeOf));
  const long = chosen.some((i) => i.long);

  const cellsAt = (scale: number, partHeight: number): Cell[] =>
    chosen.flatMap((it, n) => {
      const of = it.long && Number.isFinite(partHeight) ? Math.max(1, Math.ceil(it.height / (partHeight * it.width) - 0.15)) : 1;
      const each = Math.ceil(it.height / of);
      return Array.from({ length: of }, (_, index): Cell => {
        const y = index * each;
        const height = Math.min(each, it.height - y);
        const width = Math.round(it.width * scale);
        const label = varying.map((d) => it.is[d]).filter(Boolean).join(" · ");
        const details = [sizes.size > 1 && index === 0 ? sizeOf(it) : "", of > 1 ? `part ${index + 1} of ${of}, from ${y}px` : ""].filter(Boolean).join(" · ");
        const caption: Cell["caption"] = [];
        if (o.labels) {
          const both = [label, details].filter(Boolean).join(" · ");
          if (both.length * CAPTION_CHAR <= width) {
            if (both) caption.push({ text: both, strong: true });
          } else {
            for (const text of label ? wrap(label, width, CAPTION_CHAR) : []) caption.push({ text, strong: true });
            for (const text of details ? wrap(details, width, CAPTION_CHAR) : []) caption.push({ text, strong: false });
          }
        }
        return { item: indices[n]!, part: { index, of, y, height }, width, height: Math.round(height * scale), label: label || shared.join(" · "), caption };
      });
    });

  const finish = (scale: number, cells: Cell[], a: Arranged): Sheet => {
    const width = Math.ceil(a.width) + MARGIN * 2;
    const said = [...shared, ...(sizes.size === 1 ? [chosen[0]!.area ?? `page ${[...sizes][0]}`] : []), ...(o.shared ? [o.shared] : []), `shown at ${percent(scale)}`].join(" · ");
    const title = o.labels ? wrap(said, width - MARGIN * 2, TITLE_CHAR) : [];
    const top = MARGIN + title.length * TITLE_LINE + (title.length ? 4 : 0);
    return {
      width,
      height: Math.ceil(top + a.height + MARGIN),
      scale,
      title,
      placements: cells.map((c, i) => ({ item: c.item, part: c.part, x: MARGIN + a.at[i]!.x, y: top + a.at[i]!.y + captionOf(c), width: c.width, height: c.height, label: c.label, caption: c.caption })),
    };
  };

  const limit = o.budget.width - MARGIN * 2;
  type Way = { prefer: number; run: (cells: Cell[]) => Arranged[] };
  const limits = Array.from({ length: 16 }, (_, i) => (limit * (16 - i)) / 16);
  const ways: Way[] = o.pairs
    ? [{ prefer: 1, run: (c) => limits.map((w) => flow(c, w, undefined, 2)) }]
    : o.columns
      ? [{ prefer: 1, run: (c) => [flow(c, limit, o.columns)] }]
      : [
          ...(varying.length > 1 ? [...varying].reverse().map((d) => ({ prefer: 1.25, run: (c: Cell[]) => (c.length > chosen.length ? [] : [grid(c, items, varying, d)].filter((g) => g !== null)) })) : []),
          { prefer: 1.1, run: (c) => limits.map((w) => flow(c, w)) },
          { prefer: 1.05, run: (c) => limits.map((w) => pack(c, w)) },
          { prefer: 1, run: (c) => limits.map((w) => packTallest(c, w)) },
        ];

  /** The smallest sheet of this kind at this scale. */
  const attempt = (way: Way, scale: number, partHeight: number): Sheet | null => {
    const cells = cellsAt(scale, partHeight);
    let best: Sheet | null = null;
    for (const a of way.run(cells)) {
      const s = finish(scale, cells, a);
      if (fits(s.width, s.height, o.budget) && (!best || s.width * s.height < best.width * best.height * 0.98)) best = s;
    }
    return best;
  };

  let winner: { sheet: Sheet; score: number } | null = null;
  // A long page is also tried in columns, each this many times as high as it is wide.
  for (const partHeight of long && !o.pairs ? [Infinity, 3, 2, 1.4, 1, 0.7] : [Infinity]) {
    for (const way of ways) {
      let sheet = attempt(way, max, partHeight);
      if (!sheet) {
        let [lo, hi] = [min, max];
        sheet = attempt(way, lo, partHeight);
        if (!sheet) continue;
        for (let i = 0; i < 9; i++) {
          const mid = (lo + hi) / 2;
          const next = attempt(way, mid, partHeight);
          if (next) [sheet, lo] = [next, mid];
          else hi = mid;
        }
      }
      const parts = sheet.placements.length / chosen.length;
      const used = sheet.placements.reduce((sum, p) => sum + p.width * p.height, 0) / (sheet.width * sheet.height);
      const score = sheet.scale * way.prefer * (parts > 1 ? 0.95 - 0.01 * parts : 1) * (0.6 + 0.4 * used);
      if (!winner || score > winner.score) winner = { sheet, score };
    }
  }
  return winner?.sheet ?? null;
}

const even = <T>(list: T[], parts: number): T[][] => Array.from({ length: parts }, (_, i) => list.slice(Math.round((i * list.length) / parts), Math.round(((i + 1) * list.length) / parts)));

/**
 * As few sheets as keep the text readable. A second sheet starts where a dimension changes, when it can, so that each one
 * is about something.
 */
export function layoutSheets(items: readonly SheetItem[], o: SheetOptions): { sheets: Sheet[]; minScale: number; tooSmall: boolean } {
  const body = Math.min(...items.map((i) => i.bodyText ?? 14));
  const minScale = o.scale ?? o.minScale ?? readableScale(body);
  const max = o.scale ?? Math.max(minScale, o.maxScale ?? 1);
  const all = items.map((_, i) => i);
  const together = o.pairs ? 2 : 1;
  const build = (parts: number[][]): Sheet[] | null => {
    const sheets: Sheet[] = [];
    for (const part of parts) {
      const sheet = arrange(items, part, o, minScale, max);
      if (!sheet) return null;
      sheets.push(sheet);
    }
    return sheets;
  };
  const { varying } = dimensions(items);
  const units = all.length / together;
  for (let n = 1; n <= units; n++) {
    const ways: number[][][] = [];
    if (n > 1 && !o.pairs) {
      for (const d of varying) {
        const values = [...new Set(items.map((i) => i.is[d]))];
        if (values.length >= n) ways.push(even(values, n).map((group) => all.filter((i) => group.includes(items[i]!.is[d]))));
      }
    }
    ways.push(even(Array.from({ length: units }, (_, i) => all.slice(i * together, (i + 1) * together)), n).map((g) => g.flat()));
    for (const way of ways) {
      const sheets = build(way.filter((p) => p.length));
      if (sheets) return { sheets, minScale, tooSmall: false };
    }
  }
  // One render alone is too big even at the smallest scale: smaller is better than nothing, and the caller says so.
  const sheets = Array.from({ length: units }, (_, i) => arrange(items, all.slice(i * together, (i + 1) * together), o, 0.02, max)).filter((s) => s !== null);
  return { sheets, minScale, tooSmall: true };
}
