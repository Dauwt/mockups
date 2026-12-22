/**
 * Compares what two rendered pages show, for `mockups diff` and `mockups check` (CONTRACT.md §9). Works on the units
 * that src/cli/page-units.ts reads from a page, so it needs no browser. Units are matched by role, text and position:
 * a build has other markup than its mockup.
 */

export interface Unit {
  kind: "text" | "box" | "picture";
  role: string | null;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Seen without scrolling. */
  inView: boolean;
  /** The box it is in, as an index in the list; -1 for the page. */
  parent: number;
  /** Its place in the markup: only useful between two versions of one file. */
  path: string;
  selector: string;
  // Text
  colour?: string;
  family?: string;
  size?: number;
  weight?: number;
  italic?: boolean;
  underline?: boolean;
  struck?: boolean;
  spacing?: number;
  line?: number;
  lines?: number;
  cut?: boolean;
  // Boxes
  fill?: string;
  border?: string;
  radius?: number;
  shadow?: string;
  // Pictures
  picture?: string;
  source?: string;
}

export interface PageUnits {
  units: Unit[];
  width: number;
  height: number;
  background: string;
  /** How much wider than the screen the page is. */
  overflow: number;
  /** Elements left out because of `--ignore`. */
  ignored: number;
  /** What the page has that can't be compared, with how many. */
  notCompared: Record<string, number>;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** In the order a designer wants to hear about them. */
export const KINDS = ["missing", "extra", "text", "size", "spacing", "position", "font", "weight", "colour", "radius", "border", "picture", "overflow", "area", "content", "follows"] as const;
export type Kind = (typeof KINDS)[number];

export interface Finding {
  kind: Kind;
  /** What it is about, such as `button "Save"`. */
  what: string;
  /** What changed, in words. */
  change: string;
  /** How many elements it covers. */
  count: number;
  /** Where it is in the first page and in the second, in CSS px. Either can be empty. */
  a: Rect[];
  b: Rect[];
  /** CSS selectors of the first few elements, on each side. */
  selectors: { a: string[]; b: string[] };
  /** False when it is only seen after scrolling. */
  inView: boolean;
  /** Everything it is about, when several elements changed in the same way. */
  names?: string[];
  /** About the whole page, so there is nothing to outline. */
  whole?: boolean;
}

export interface CompareOptions {
  /** Two versions of the same files, whose markup can be trusted to match. */
  sameMarkup: boolean;
  /** Differences in position and size up to this many px are ignored. */
  tolerance: number;
}

export interface Comparison {
  findings: Finding[];
  /** Units of the first page, how many were found in the second, and units of the second. */
  total: number;
  matched: number;
  other: number;
}

/** Words that read as one line are one text, whether they are in one element or in three. */
export function joinRuns(units: Unit[]): Unit[] {
  const out: Unit[] = [];
  const moved: number[] = [];
  for (const u of units) {
    const last = out.at(-1);
    const gap = last ? u.x - last.x - last.w : Infinity;
    const alike = last && last.kind === "text" && u.kind === "text" && last.parent === (u.parent < 0 ? -1 : moved[u.parent]) && last.role === u.role && last.lines === 1 && u.lines === 1 && !last.cut
      && last.size === u.size && last.weight === u.weight && last.colour === u.colour && last.family === u.family && last.italic === u.italic && last.underline === u.underline && last.struck === u.struck;
    if (alike && Math.abs(last.y - u.y) < 2 && gap > -2 && gap < u.size! * 0.45) {
      const right = Math.max(last.x + last.w, u.x + u.w);
      out[out.length - 1] = { ...last, text: `${last.text} ${u.text}`, w: right - last.x, h: Math.max(last.h, u.h), cut: u.cut ?? false };
      moved.push(out.length - 1);
      continue;
    }
    moved.push(out.length);
    out.push({ ...u, parent: u.parent < 0 ? -1 : moved[u.parent]! });
  }
  return out;
}

// Matching --------------------------------------------------------------------

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Spaces between elements can't be told from the page, so they don't count. */
const sameText = (a: string, b: string) => a === b || a.replace(/\s/g, "") === b.replace(/\s/g, "");
/** 1 for the same words, 0 for none in common. */
export function similarity(a: string, b: string): number {
  if (sameText(a, b)) return 1;
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  if (x === y) return 0.95;
  if (x.replace(/\d+/g, "0") === y.replace(/\d+/g, "0")) return 0.8;
  const [p, q] = [words(a), words(b)];
  if (!p.length || !q.length) return 0;
  const left = [...q];
  let common = 0;
  for (const w of p) {
    const i = left.indexOf(w);
    if (i >= 0) {
      left.splice(i, 1);
      common++;
    }
  }
  return ((2 * common) / (p.length + q.length)) * 0.8;
}

const near = (a: number, b: number) => Math.min(a, b) / Math.max(a, b, 1);

function match(a: Unit[], b: Unit[], pageWidth: number, o: CompareOptions): Map<number, number> {
  const pairs = new Map<number, number>();
  const taken = new Set<number>();
  /** How far the content around a matched unit moved, to look for its neighbours in the right place. */
  const anchors: { x: number; y: number; dx: number; dy: number }[] = [];
  const shiftAt = (u: Unit) => {
    let best = { dx: 0, dy: 0 };
    let closest = 600;
    for (const s of anchors) {
      const d = Math.abs(s.y - u.y) + Math.abs(s.x - u.x) * 0.3;
      if (d < closest) [closest, best] = [d, s];
    }
    return best;
  };
  const names = (list: Unit[]) => list.map((u) => (u.parent >= 0 ? list[u.parent]!.text : ""));
  const [aNames, bNames] = [names(a), names(b)];
  const reach = Math.max(300, pageWidth * 0.4);

  const pass = (accept: (u: Unit, v: Unit, same: number, distance: number, path: boolean) => boolean) => {
    const candidates: { i: number; j: number; score: number }[] = [];
    for (let i = 0; i < a.length; i++) {
      if (pairs.has(i)) continue;
      const u = a[i]!;
      const shift = shiftAt(u);
      for (let j = 0; j < b.length; j++) {
        const v = b[j]!;
        if (u.kind !== v.kind || taken.has(j)) continue;
        const path = o.sameMarkup && u.path === v.path;
        const distance = Math.hypot(u.x + u.w / 2 + shift.dx - v.x - v.w / 2, (u.y + u.h / 2 + shift.dy - v.y - v.h / 2) * 0.8);
        if (u.text !== v.text && !path && distance > reach) continue;
        const same = u.text || v.text ? similarity(u.text, v.text) : u.kind === "text" ? 0 : 0.5;
        if (!accept(u, v, same, distance, path)) continue;
        const shape = u.kind === "text" ? (near(u.size!, v.size!) + near(u.weight!, v.weight!)) / 2 : (near(u.w, v.w) + near(u.h, v.h)) / 2;
        const around = aNames[i] === bNames[j] ? 1 : similarity(aNames[i]!.slice(0, 80), bNames[j]!.slice(0, 80));
        const role = u.role === v.role ? 1 : 0;
        const source = u.source && u.source === v.source ? 1 : 0;
        candidates.push({ i, j, score: same * 5 + Math.max(0, 1 - distance / reach) * 3 + shape * 2 + around * 1.5 + role + (path ? 2 : 0) + source * 2 });
      }
    }
    candidates.sort((p, q) => q.score - p.score);
    const found: typeof anchors = [];
    for (const { i, j } of candidates) {
      if (pairs.has(i) || taken.has(j)) continue;
      pairs.set(i, j);
      taken.add(j);
      const [u, v] = [a[i]!, b[j]!];
      if (u.kind === "text") found.push({ x: u.x, y: u.y, dx: v.x - u.x, dy: v.y + v.h / 2 - u.y - u.h / 2 });
    }
    anchors.push(...found);
  };

  // Text that is far from where it was has moved with its neighbours; one word alone is in another row by chance.
  const votes = new Map<number, number>();
  const step = (u: Unit, v: Unit) => Math.round((v.y - u.y) / 6);
  for (const u of a) {
    if (u.kind !== "text") continue;
    const there = new Set(b.filter((v) => v.kind === "text" && v.text === u.text && Math.abs(v.x - u.x) < reach).map((v) => step(u, v)));
    if (there.size <= 6) for (const d of there) votes.set(d, (votes.get(d) ?? 0) + 1);
  }
  const together = (u: Unit, v: Unit) => [-1, 0, 1].reduce((sum, d) => sum + (votes.get(step(u, v) + d) ?? 0), 0) >= 4;

  // What says the same first; then what is in the same place; between versions, also what has the same place in the markup.
  pass((u, _v, same, distance, path) => u.kind === "text" && same >= 0.95 && (path || distance < 40));
  pass((u, v, same, distance) => u.kind === "text" && same >= 0.95 && (distance < 40 || together(u, v) || u.text.length > 24));
  pass((u, v, same, distance, path) => u.kind !== "text" && ((same >= 0.95 && Boolean(u.text)) || path) && (path || distance < reach) && near(u.w, v.w) > 0.4 && near(u.h, v.h) > 0.4);
  // A list with other rows, or a row with other words, still looks the same and starts and ends at the same sides.
  pass((u, v, _same, distance) => u.kind === "box" && !o.sameMarkup && distance < 260 && Math.abs(u.x - v.x) < 6 && near(u.w, v.w) > 0.97 && u.fill === v.fill && u.border === v.border && Math.abs(u.radius! - v.radius!) < 2);
  pass((u, v, same, distance, path) => {
    // Other words, in another size and weight, is another text that happens to be there.
    if (u.kind === "text" && same < 0.4 && (near(u.size!, v.size!) < 0.85 || Math.abs(u.weight! - v.weight!) >= 100)) return false;
    if (path) return u.kind !== "text" || same > 0 || distance < 60;
    if (u.kind === "text") return (same >= 0.4 && distance < 160) || (distance < 14 + Math.abs(u.w - v.w) / 2 && near(u.size!, v.size!) > 0.6);
    if (u.kind === "picture") return distance < 40 && near(u.w, v.w) > 0.4 && near(u.h, v.h) > 0.4;
    return distance < 60 && near(u.w, v.w) > 0.6 && near(u.h, v.h) > 0.5 && (same > 0.2 || !u.text || !v.text || distance < 12);
  });
  pass((u, _v, same) => u.kind === "text" && same >= 0.95);
  return pairs;
}

// Words -----------------------------------------------------------------------

const quote = (text: string, max = 40) => `"${text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text}"`;
const n = (value: number) => String(Math.round(value * 10) / 10);
/** Lengths on the page: tenths only matter in small ones. */
const len = (value: number) => (Math.abs(value) < 10 ? n(value) : String(Math.round(value)));
const both = (from: number, to: number, unit = "px") => (Math.round(from) === Math.round(to) ? `${n(from)}${unit} → ${n(to)}${unit}` : `${len(from)}${unit} → ${len(to)}${unit}`);
const arrow = (from: string, to: string) => `${from} → ${to}`;

function nameOf(units: Unit[], i: number): string {
  const u = units[i]!;
  if (u.kind === "text") return u.role ? `${u.role} ${quote(u.text)}` : quote(u.text);
  const parent = u.parent >= 0 ? units[u.parent]! : null;
  if (u.kind === "picture") {
    const what = u.picture === "svg" || (u.w <= 48 && u.h <= 48) ? "icon" : u.picture === "img" ? "image" : (u.picture ?? "picture");
    if (u.text) return `${what} ${quote(u.text)}`;
    const holder = parent?.text && parent.text.length < 60 ? ` in ${nameOf(units, u.parent)}` : "";
    return holder ? what + holder : `${what} at ${Math.round(u.x)},${Math.round(u.y)}`;
  }
  const what = u.role ?? (Math.min(u.w, u.h) <= 2 ? "line" : "box");
  // The words that are seen, without the ones repeated for screen readers.
  const said = u.role ? units.filter((v) => v.parent === i && v.kind === "text") : [];
  if (said.length === 1) return `${what} ${quote(said[0]!.text)}`;
  // A small box that says nothing, such as a dot or a line, is found by its place.
  return u.text ? `${what} ${quote(u.text)}` : `${what} at ${Math.round(u.x)},${Math.round(u.y)} (${len(u.w)}×${len(u.h)})`;
}

const FAMILY_NOISE = /^_+|_[0-9a-f]{6}$|\s*(variable|vf)$/gi;
const family = (name = "") => name.replace(FAMILY_NOISE, "").replace(/_/g, " ").trim().toLowerCase();

/** How different two colours look: 0 to about 1, in OKLab. */
export function colourDistance(a: string, b: string): number {
  const lab = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]!));
}
const isHex = (c: string | undefined): c is string => /^#[0-9a-f]{6}$/.test(c ?? "");

interface Change {
  kind: Kind;
  text: string;
  /** The width or height of a box, which may only follow what is in it. */
  box?: boolean;
}

function changesOf(u: Unit, v: Unit, o: CompareOptions): Change[] {
  const out: Change[] = [];
  const push = (kind: Kind, text: string) => out.push({ kind, text });
  const colours = (kind: Kind, what: string, from?: string, to?: string) => {
    if (from === to || !from || !to || from === "unknown" || to === "unknown") return;
    if (isHex(from) && isHex(to) && colourDistance(from, to) < (o.sameMarkup ? 0.004 : 0.02)) return;
    const say = (c: string) => (c.startsWith("picture") ? "picture or gradient" : c);
    push(kind, from.startsWith("picture") && to.startsWith("picture") ? `${what} is another picture or gradient` : `${what} ${arrow(say(from), say(to))}`);
  };
  const t = o.tolerance;
  if (u.kind === "text") {
    const same = sameText(u.text, v.text);
    if (!same) push("text", `text ${arrow(quote(u.text, 60), quote(v.text, 60))}`);
    if (Math.abs(u.size! - v.size!) >= 0.45) push("size", `${n(u.size!)}px → ${n(v.size!)}px`);
    if (same && u.lines !== v.lines) push("size", v.lines! > u.lines! ? `wraps to ${v.lines} lines, was ${u.lines}` : `${v.lines} line${v.lines === 1 ? "" : "s"}, was ${u.lines}`);
    if (same && u.cut !== v.cut) push("size", v.cut ? "now cut off with …" : "no longer cut off with …");
    if (u.lines! > 1 && v.lines! > 1 && u.line && v.line && Math.abs(u.line - v.line) > 1 && Math.abs(u.size! - v.size!) < 0.45) push("spacing", `line height ${n(u.line)}px → ${n(v.line)}px`);
    if (family(u.family) !== family(v.family)) push("font", `font ${arrow(u.family!, v.family!)}`);
    if (u.italic !== v.italic) push("font", v.italic ? "now italic" : "no longer italic");
    if (Math.abs((u.spacing ?? 0) - (v.spacing ?? 0)) > 0.3) push("font", `letter spacing ${n(u.spacing!)}px → ${n(v.spacing!)}px`);
    if (Math.abs(u.weight! - v.weight!) >= 50) push("weight", `weight ${u.weight} → ${v.weight}`);
    if (u.underline !== v.underline) push("font", v.underline ? "now underlined" : "no longer underlined");
    if (u.struck !== v.struck) push("font", v.struck ? "now struck through" : "no longer struck through");
    colours("colour", "colour", u.colour, v.colour);
  } else {
    if (Math.abs(u.w - v.w) > t || Math.abs(u.h - v.h) > t) {
      const [w, h] = [Math.abs(u.w - v.w) > t, Math.abs(u.h - v.h) > t];
      const text = w && h ? `${len(u.w)}×${len(u.h)} → ${len(v.w)}×${len(v.h)}` : w ? `width ${both(u.w, v.w)}` : `height ${both(u.h, v.h)}`;
      out.push({ kind: "size", text, box: true });
    }
    if (u.kind === "box") {
      colours("colour", "fill", u.fill, v.fill);
      if (Math.abs(u.radius! - v.radius!) > (o.sameMarkup ? 0.4 : 1.5)) push("radius", `radius ${n(u.radius!)}px → ${n(v.radius!)}px`);
      if (u.border !== v.border) {
        const [p, q] = [u.border!, v.border!].map((b) => /^([\d.]+)px (#\w{6})$/.exec(b));
        const alike = p && q && Math.abs(Number(p[1]) - Number(q[1])) < 0.3 && colourDistance(p[2]!, q[2]!) < (o.sameMarkup ? 0.004 : 0.03);
        if (!alike) push("border", u.border && v.border ? `border ${arrow(u.border, v.border)}` : v.border ? `now has a border (${v.border})` : `no border, was ${u.border}`);
      }
      if (Boolean(u.shadow) !== Boolean(v.shadow)) push("border", v.shadow ? "now has a shadow" : "no longer has a shadow");
      else if (o.sameMarkup && u.shadow !== v.shadow) push("border", "another shadow");
    } else {
      colours("colour", "colour", u.colour, v.colour);
      if (o.sameMarkup && u.source !== v.source) push("picture", "another picture");
    }
  }
  return out;
}

// Comparing -------------------------------------------------------------------

const rect = ({ x, y, w, h }: Rect): Rect => ({ x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
export const union = (list: Rect[]): Rect => {
  const [x, y] = [Math.min(...list.map((r) => r.x)), Math.min(...list.map((r) => r.y))];
  return { x, y, w: Math.max(...list.map((r) => r.x + r.w)) - x, h: Math.max(...list.map((r) => r.y + r.h)) - y };
};
const order = (k: Kind) => KINDS.indexOf(k);
const some = (names: string[], max = 4) => {
  // "box at 22,292 (10×10)" seven times is "7 of box (10×10), the first at 22,292".
  const nameless = new Map<string, string[]>();
  for (const name of new Set(names)) {
    const [, what, at, size = ""] = /^(\w+) at (\S+?,\S+)( \(.+\))?$/.exec(name) ?? [];
    if (what) nameless.set(what + size, [...(nameless.get(what + size) ?? []), at!]);
  }
  const unique = [...new Set(names.map((name) => {
    const [, what, , size = ""] = /^(\w+) at (\S+?,\S+)( \(.+\))?$/.exec(name) ?? [];
    const places = what ? nameless.get(what + size)! : [];
    return places.length > 1 ? `${places.length}× ${what}${size}, first at ${places[0]}` : name;
  }))];
  return unique.slice(0, max).join(", ") + (unique.length > max ? ` and ${unique.length - max} more` : "");
};
/** How far an edge moved, whichever edge the content is aligned to. */
const least = (...deltas: number[]) => deltas.reduce((best, d) => (Math.abs(d) < Math.abs(best) ? d : best));

export function compare(a: PageUnits, b: PageUnits, o: CompareOptions): Comparison {
  const [A, B] = [joinRuns(a.units), joinRuns(b.units)];
  const pairs = match(A, B, a.width, o);
  const back = new Map([...pairs].map(([i, j]) => [j, i]));
  const findings: Finding[] = [];
  const add = (kind: Kind, what: string, change: string, i: number[], j: number[], extra: Partial<Finding> = {}) =>
    findings.push({
      kind,
      what,
      change,
      count: Math.max(i.length, j.length),
      a: i.map((k) => rect(A[k]!)),
      b: j.map((k) => rect(B[k]!)),
      selectors: { a: [...new Set(i.map((k) => A[k]!.selector))].slice(0, 3), b: [...new Set(j.map((k) => B[k]!.selector))].slice(0, 3) },
      inView: [...i.map((k) => A[k]!), ...j.map((k) => B[k]!)].some((u) => u.inView),
      ...extra,
    });

  // One thing for each container that is missing with everything in it, and for each run of loose neighbours.
  /** Boxes of the first page that have more or fewer rows in the second. */
  const otherRows = new Set<number>();
  const alone = (units: Unit[], known: (k: number) => boolean, kind: "missing" | "extra") => {
    const roots = new Map<number | string, number[]>();
    const inside = new Map<number, number>();
    for (let k = 0; k < units.length; k++) {
      if (known(k)) continue;
      let top = k;
      for (let up = units[k]!.parent; up >= 0; up = units[up]!.parent) if (!known(up)) top = up;
      if (top !== k) inside.set(top, (inside.get(top) ?? 0) + 1);
      else {
        // Dots, lines and icons that say nothing are one thing, wherever they are.
        const u = units[k]!;
        const group = u.kind !== "text" && !u.text ? `${u.kind} ${Math.round(u.w)}×${Math.round(u.h)}` : u.parent;
        roots.set(group, [...(roots.get(group) ?? []), k]);
      }
    }
    for (const [, list] of roots) {
      // A row more or less of something that is on both pages is most likely other data.
      const repeats = (k: number) => {
        const u = units[k]!;
        const alike = (v: Unit) => v.kind === u.kind && v.role === u.role && (u.kind === "text" ? v.size === u.size && v.weight === u.weight && v.colour === u.colour : near(v.w, u.w) > 0.95 && near(v.h, u.h) > 0.9 && v.fill === u.fill && v.radius === u.radius);
        return !o.sameMarkup && u.kind !== "picture" && units.filter((v, m) => m !== k && v.parent === u.parent && known(m) && alike(v)).length >= 2;
      };
      for (const rows of [true, false]) {
        const chosen = list.filter((k) => repeats(k) === rows);
        if (!chosen.length) continue;
        const boxes = chosen.filter((k) => units[k]!.kind === "box" || inside.has(k));
        // Boxes of one size next to each other are a row or a list.
        const groups: number[][] = [];
        for (const k of boxes) {
          const alike = groups.find((g) => near(units[g[0]!]!.w, units[k]!.w) > 0.7 && near(units[g[0]!]!.h, units[k]!.h) > 0.8);
          if (alike) alike.push(k);
          else groups.push([k]);
        }
        const loose = chosen.filter((k) => !boxes.includes(k));
        if (loose.length) groups.push(loose);
        for (const g of groups) {
          const within = g.reduce((sum, k) => sum + (inside.get(k) ?? 0), 0);
          const change = kind === "missing" ? "missing" : "added";
          const detail = within ? ` with ${within === 1 ? "the element" : `the ${within} elements`} in ${g.length > 1 ? "them" : "it"}` : "";
          const what = some(g.map((k) => nameOf(units, k)), 6);
          if (rows) for (let up = kind === "missing" ? units[g[0]!]!.parent : (back.get(units[g[0]!]!.parent) ?? -1); up >= 0; up = A[up]!.parent) otherRows.add(up);
          add(rows ? "content" : kind, what, rows ? `${change}${detail}: repeats others next to it, so probably other data` : change + detail, kind === "missing" ? g : [], kind === "extra" ? g : []);
        }
      }
    }
  };
  alone(A, (k) => pairs.has(k), "missing");
  alone(B, (k) => back.has(k), "extra");

  // A button and its text are one thing: changes to both are told together.
  const subjects = new Map<number, number[]>();
  const children = new Map<number, number[]>();
  A.forEach((u, k) => children.set(u.parent, [...(children.get(u.parent) ?? []), k]));
  const subjectOf = (k: number): number => {
    const parent = A[k]!.parent;
    if (A[k]!.kind !== "text" || parent < 0 || !pairs.has(parent)) return k;
    const texts = children.get(parent)!.filter((c) => A[c]!.kind === "text");
    return texts.length === 1 && A[parent]!.role && A[parent]!.h < 80 ? parent : k;
  };
  for (const k of pairs.keys()) subjects.set(subjectOf(k), [...(subjects.get(subjectOf(k)) ?? []), k]);

  const delta = (k: number) => {
    const [u, v] = [A[k]!, B[pairs.get(k)!]!];
    return { dx: least(v.x - u.x, v.x + v.w - u.x - u.w, v.x + v.w / 2 - u.x - u.w / 2), dy: least(v.y - u.y, v.y + v.h - u.y - u.h, v.y + v.h / 2 - u.y - u.h / 2) };
  };
  const grew = (k: number) => {
    const [u, v] = [A[k]!, B[pairs.get(k)!]!];
    return { dw: v.w - u.w, dh: v.h - u.h };
  };
  const matchedParent = (k: number): number => {
    let up = A[k]!.parent;
    while (up >= 0 && !pairs.has(up)) up = A[up]!.parent;
    return up;
  };
  const t = o.tolerance;

  // The same change on many elements is one finding.
  const groups = new Map<string, { changes: Change[]; members: number[] }>();
  const texts: number[] = [];
  for (const [subject, members] of subjects) {
    const changes = members.flatMap((k) => changesOf(A[k]!, B[pairs.get(k)!]!, o)).sort((p, q) => order(p.kind) - order(q.kind));
    if (!changes.length) continue;
    if (changes.some((c) => c.box)) {
      // A box that only follows what is in it is told by what is in it.
      const { dw, dh } = grew(subject);
      const cause = (otherRows.has(subject) && Math.abs(dw) <= t) || [...pairs.keys()].some((k) => {
        if (k === subject || A[k]!.kind === "picture") return false;
        let up = A[k]!.parent;
        while (up >= 0 && up !== subject) up = A[up]!.parent;
        if (up !== subject) return false;
        const g = grew(k);
        const own = changesOf(A[k]!, B[pairs.get(k)!]!, o).some((c) => c.kind === "size" || c.kind === "text");
        return own && (Math.abs(dw) <= t || Math.abs(g.dw - dw) <= t) && (Math.abs(dh) <= t || Math.abs(g.dh - dh) <= t);
      });
      const only = cause ? changes.filter((c) => !c.box) : changes;
      if (!only.length) continue;
      changes.splice(0, changes.length, ...only);
    }
    // Names, dates and numbers differ in a build without being wrong.
    const u = A[subject]!;
    const plain = !u.role || /^(cell|link|listitem|option|row|gridcell)$/.test(u.role);
    if (!o.sameMarkup && plain && changes[0]!.kind === "text" && u.kind === "text") {
      texts.push(subject);
      changes.shift();
      if (!changes.length) continue;
    }
    const key = changes.map((c) => c.text).join("; ");
    const group = groups.get(key) ?? { changes, members: [] };
    group.members.push(subject);
    groups.set(key, group);
  }
  const say = (k: number) => {
    const [u, v] = [A[k]!, B[pairs.get(k)!]!];
    return arrow(quote(u.text, 30), quote(v.text, 30));
  };
  if (texts.length >= 3) {
    add("content", `${texts.length} texts`, `differ where the place and role match, so probably other data: ${some(texts.map(say), 5)}`, texts, texts.map((k) => pairs.get(k)!));
  } else for (const k of texts) add("text", nameOf(A, k), `text ${say(k)}`, [k], [pairs.get(k)!]);

  // Moves, measured inside the box each element is in, so a box that moves takes its contents along.
  const moves = new Map<string, { dx: number; dy: number; members: number[]; parent: number }>();
  for (const k of [...pairs.keys()].sort((p, q) => A[p]!.y - A[q]!.y || A[p]!.x - A[q]!.x)) {
    const parent = matchedParent(k);
    const own = delta(k);
    const base = parent >= 0 ? delta(parent) : { dx: 0, dy: 0 };
    const growth = parent >= 0 ? grew(parent) : { dw: b.width - a.width, dh: 0 };
    // Content that keeps its distance to one side of its box, or its middle, hasn't moved in it.
    const [u, v] = [A[k]!, B[pairs.get(k)!]!];
    const holds = (d: number, start: number, size: number) => least(d, d - size, d - size / 2, start);
    const p = parent >= 0 ? [A[parent]!, B[pairs.get(parent)!]!] : null;
    let dx = holds(own.dx - base.dx, p ? v.x - p[1]!.x - (u.x - p[0]!.x) : own.dx, growth.dw);
    let dy = holds(own.dy - base.dy, p ? v.y - p[1]!.y - (u.y - p[0]!.y) : own.dy, growth.dh);
    // Other words or another size make it wider, and that moves its edges.
    if (Math.abs(dx) <= Math.abs(grew(k).dw) && (u.text !== v.text || u.size !== v.size || (children.get(k) ?? []).some((c) => pairs.has(c) && (A[c]!.size !== B[pairs.get(c)!]!.size || A[c]!.text !== B[pairs.get(c)!]!.text)))) dx = 0;
    if (Math.abs(dx) <= t) dx = 0;
    if (Math.abs(dy) <= t) dy = 0;
    if (!dx && !dy) continue;
    const list = [...moves.values()].find((m) => m.parent === parent && Math.abs(m.dx - dx) <= Math.max(1, t / 2) && Math.abs(m.dy - dy) <= Math.max(1, t / 2));
    if (list) list.members.push(k);
    else moves.set(`${parent}|${dx}|${dy}|${k}`, { dx, dy, members: [k], parent });
  }
  const moved = [...moves.values()];
  const how = (dx: number, dy: number) => [dy && `${len(Math.abs(dy))}px ${dy > 0 ? "down" : "up"}`, dx && `${len(Math.abs(dx))}px ${dx > 0 ? "right" : "left"}`].filter(Boolean).join(" and ");
  for (const m of moved) {
    const first = m.members[0]!;
    const top = A[first]!.y;
    const siblings = [...pairs.keys()].filter((k) => matchedParent(k) === m.parent && !m.members.includes(k));
    const above = siblings.filter((k) => A[k]!.y + A[k]!.h <= top + 2 && A[k]!.x < A[first]!.x + A[first]!.w && A[k]!.x + A[k]!.w > A[first]!.x).sort((p, q) => A[q]!.y + A[q]!.h - A[p]!.y - A[p]!.h)[0];
    // Pushed by something above that is new, gone or another size.
    const taller = siblings.find((k) => A[k]!.y + A[k]!.h <= top + 2 && Math.abs(grew(k).dh - m.dy) <= Math.max(2, t) && Math.abs(m.dy) > t);
    const before = (units: Unit[], known: (k: number) => boolean, limit: number, parent: number) => units.findIndex((u, k) => !known(k) && u.parent === parent && u.y <= limit + 2);
    // Or, in a row, by a neighbour that got wider or narrower.
    const wider = m.dy ? undefined : siblings.find((k) => A[k]!.y < top + A[first]!.h && A[k]!.y + A[k]!.h > top && Math.abs(grew(k).dw - (A[k]!.x < A[first]!.x ? m.dx : -m.dx)) <= Math.max(2, t) && Math.abs(grew(k).dw) > t);
    const added = m.dy > 0 ? before(B, (k) => back.has(k), B[pairs.get(first)!]!.y, m.parent < 0 ? -1 : pairs.get(m.parent)!) : -1;
    const gone = m.dy < 0 ? before(A, (k) => pairs.has(k), top, m.parent) : -1;
    const names = some(m.members.filter((k) => !m.members.includes(A[k]!.parent)).map((k) => nameOf(A, k)), 3);
    const cause = wider !== undefined ? `${nameOf(A, wider)} is ${len(Math.abs(grew(wider).dw))}px ${grew(wider).dw > 0 ? "wider" : "narrower"}` : taller !== undefined ? `${nameOf(A, taller)} is ${len(Math.abs(grew(taller).dh))}px ${m.dy > 0 ? "taller" : "shorter"}` : added >= 0 ? `${nameOf(B, added)} was added above` : gone >= 0 ? `${nameOf(A, gone)} is gone` : "";
    const to = m.members.map((k) => pairs.get(k)!);
    if (cause) add("follows", names, `moved ${how(m.dx, m.dy)}, because ${cause}`, m.members, to);
    else if (above !== undefined && !m.dx) {
      const gap = (units: Unit[], p: number, q: number) => units[q]!.y - units[p]!.y - units[p]!.h;
      const [from, now] = [gap(A, above, first), gap(B, pairs.get(above)!, pairs.get(first)!)];
      if (Math.abs(now - from) > t) {
        const rest = m.members.length - 1;
        add("spacing", nameOf(A, first), `space below ${nameOf(A, above)} ${both(from, now)}${rest ? `, and ${rest} more element${rest === 1 ? "" : "s"} moved with it` : ""}`, m.members, to);
      } else add("position", names, `moved ${how(m.dx, m.dy)}`, m.members, to);
    } else add("position", names, `moved ${how(m.dx, m.dy)}`, m.members, to);
  }

  for (const { changes, members } of groups.values()) {
    add(changes[0]!.kind, some(members.map((k) => nameOf(A, k))), changes.map((c) => c.text).join("; "), members, members.map((k) => pairs.get(k)!), { names: members.map((k) => nameOf(A, k)) });
  }
  if (a.background !== b.background && colourDistance(a.background, b.background) > (o.sameMarkup ? 0.004 : 0.02)) {
    findings.push({ kind: "colour", what: "page background", change: arrow(a.background, b.background), count: 1, a: [], b: [], selectors: { a: ["body"], b: ["body"] }, inView: true });
  }
  if (Math.abs(b.overflow - a.overflow) > 1) {
    const change = b.overflow > 1 ? `is ${n(b.overflow)}px wider than the screen, so it scrolls sideways${a.overflow > 1 ? ` (was ${n(a.overflow)}px)` : ""}` : `no longer scrolls sideways (was ${n(a.overflow)}px too wide)`;
    findings.push({ kind: "overflow", what: "page", change, count: 1, a: [], b: [], selectors: { a: [], b: [] }, inView: true });
  }
  // Two different pages: listing every element of both would say less than this.
  if (A.length > 12 && pairs.size < A.length * 0.4) {
    const change = o.sameMarkup ? `is mostly new: ${pairs.size} of its ${A.length} elements are still there, out of ${B.length} now` : `looks like another page: only ${pairs.size} of the ${A.length} elements were found. Is this the right address and state?`;
    findings.splice(0, findings.length, { kind: "missing", what: "page", change, count: 1, a: [], b: [], selectors: { a: [], b: [] }, inView: true, whole: true });
  }
  sortFindings(findings);
  return { findings, total: A.length, matched: pairs.size, other: B.length };
}

export const sortFindings = (list: Finding[]): Finding[] => list.sort((p, q) => order(p.kind) - order(q.kind) || Number(q.inView) - Number(p.inView) || q.count - p.count);

// Several views ---------------------------------------------------------------

export interface MergedFinding extends Omit<Finding, "a" | "b" | "selectors"> {
  id: number;
  selectors: Finding["selectors"];
  /** The same difference with other numbers or colours on other devices or themes. */
  varies?: boolean;
  /** Where it was seen: the position of the view, and its places there. */
  views: { view: number; a: Rect[]; b: Rect[] }[];
}

/** One finding for the same difference on every state, device and theme, numbered most important first. */
export function mergeFindings(perView: Finding[][]): MergedFinding[] {
  const merged = new Map<string, MergedFinding>();
  const entries: MergedFinding[] = [];
  const shape = (text: string) => text.replace(/#[0-9a-f]{6}\b/g, "colour").replace(/(?<![\p{L}"])\d+(\.\d+)?/gu, "0");
  perView.forEach((findings, view) => {
    // Two things on one page that differ only in their numbers stay two.
    const seen = new Map<string, number>();
    for (const f of findings) {
      const alike = `${f.kind}|${shape(f.what)}|${shape(f.change)}`;
      seen.set(alike, (seen.get(alike) ?? 0) + 1);
      const key = `${alike}|${seen.get(alike)}`;
      // The same change on more or fewer elements, because a state or device shows others, is still that change.
      const change = f.names ? `${f.kind}|${f.change}` : key;
      const known = [merged.get(key), merged.get(change)].find((m) => m && !m.views.some((v) => v.view === view));
      if (!known) {
        const { a, b, ...rest } = f;
        const entry = { ...rest, id: 0, views: [{ view, a, b }] };
        for (const k of [key, change]) if (!merged.has(k)) merged.set(k, entry);
        entries.push(entry);
        continue;
      }
      known.views.push({ view, a: f.a, b: f.b });
      if (known.names && f.names) known.what = some((known.names = [...new Set([...known.names, ...f.names])]));
      if (known.change !== f.change) known.varies = true;
      known.count = Math.max(known.count, f.count);
      known.inView ||= f.inView;
    }
  });
  const list = entries.sort((p, q) => order(p.kind) - order(q.kind) || Number(q.inView) - Number(p.inView) || q.views.length - p.views.length || q.count - p.count);
  list.forEach((f, i) => (f.id = i + 1));
  return list;
}

/** The fewest views that show every finding, so an image doesn't repeat itself. */
export function coveringViews(findings: MergedFinding[]): number[] {
  return fewestViews(findings.filter((f) => f.kind !== "follows" && f.kind !== "content" && f.inView && (f.whole || f.views.some((v) => v.a.length + v.b.length))));
}
export function fewestViews(findings: readonly { views: readonly { view: number }[] }[]): number[] {
  const left = new Set(findings);
  const chosen: number[] = [];
  while (left.size) {
    const gain = new Map<number, number>();
    for (const f of left) for (const v of f.views) gain.set(v.view, (gain.get(v.view) ?? 0) + 1);
    const [view] = [...gain].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]!;
    chosen.push(view);
    for (const f of [...left]) if (f.views.some((v) => v.view === view)) left.delete(f);
  }
  return chosen.sort((p, q) => p - q);
}
