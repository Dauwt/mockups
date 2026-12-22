/**
 * The rules of `mockups a11y` (CONTRACT.md §9): contrast, sizes of targets, and how problems with one cause become one
 * finding. No browser here, so the rules can be tested alone.
 */
import type { Rect } from "./compare.ts";

/** What is checked unless it is turned off, for one run or for a set. */
export const A11Y_CHECKS = ["contrast", "targets", "names", "text", "keyboard"] as const;
export type A11yCheck = (typeof A11Y_CHECKS)[number];

export type Rgb = readonly [number, number, number];

// Contrast --------------------------------------------------------------------

export const hex = (c: Rgb): string => `#${c.map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;
export const rgb = (value: string): Rgb => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as unknown as Rgb;
/** A colour with some transparency, as it looks on another. */
export const over = (top: Rgb, alpha: number, below: Rgb): Rgb => top.map((n, i) => n * alpha + below[i]! * (1 - alpha)) as unknown as Rgb;

export function luminance(c: Rgb): number {
  const [r, g, b] = c.map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: Rgb, b: Rgb): number {
  const [p, q] = [luminance(a), luminance(b)];
  return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
}
/** Never rounded up: 4.49 isn't 4.5. */
export const ratioText = (n: number): string => `${(Math.floor(n * 10 + 1e-6) / 10).toFixed(1)}:1`;

/** What WCAG 2.2 AA asks of text: less when it is large. */
export const neededFor = (size: number, weight: number): 3 | 4.5 => (size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5);

/** Colours read from the screen can be one step off. */
const ROUNDING = 0.05;

/** Points of a text or part: its colour, the colour behind it, and how many points have them. */
export type Sample = readonly [front: Rgb, behind: Rgb, count: number];
export interface Verdict {
  is: "fine" | "low" | "unsure";
  /** At the place where most of it can be judged by, and the extremes. */
  ratio: number;
  from: number;
  to: number;
  front: Rgb;
  behind: Rgb;
}
/** One colour behind gives one answer. A picture or gradient gives an answer only when nearly all of it agrees. */
export function judge(samples: readonly Sample[], need: number): Verdict | null {
  const all = samples.map(([front, behind, count]) => ({ front, behind, count, ratio: contrast(front, behind) })).sort((p, q) => p.ratio - q.ratio);
  const total = all.reduce((sum, s) => sum + s.count, 0);
  if (!total) return null;
  const at = (part: number) => {
    let seen = 0;
    return all.find((s) => (seen += s.count) >= total * part) ?? all.at(-1)!;
  };
  const low = all.filter((s) => s.ratio < need - ROUNDING).reduce((sum, s) => sum + s.count, 0) / total;
  const [from, middle, to] = [at(0.05), at(0.5), at(0.95)];
  const is = low <= 0.05 ? "fine" : low >= 0.8 ? "low" : "unsure";
  return { is, ratio: middle.ratio, from: from.ratio, to: to.ratio, front: middle.front, behind: middle.behind };
}

/** The closest colour that is enough, keeping the hue: of the text, or of what is behind when the text can't go further. */
export function betterColour(front: Rgb, behind: Rgb, need: number): { change: "front" | "behind"; to: string } | null {
  const lighter = luminance(front) > luminance(behind);
  const towards = (from: Rgb, end: number, fixed: Rgb): string | null => {
    for (let i = 1; i <= 100; i++) {
      const c = over([end, end, end], i / 100, from).map(Math.round) as unknown as Rgb;
      if (contrast(c, fixed) >= need) return hex(c);
    }
    return null;
  };
  // White or black text is a choice; the colour behind it is what can give.
  const extreme = luminance(front) > 0.9 || luminance(front) < 0.01;
  const own = extreme ? null : towards(front, lighter ? 255 : 0, behind);
  if (own) return { change: "front", to: own };
  const other = towards(behind, lighter ? 0 : 255, front);
  return other ? { change: "behind", to: other } : null;
}

// Targets ---------------------------------------------------------------------

/** WCAG 2.2, 2.5.8: 24 × 24 CSS px, or that much room. */
export const TARGET = 24;
export interface Target {
  rect: Rect;
  /** Targets around it or in it, which aren't neighbours. */
  related: readonly number[];
  /** Excused by an exception: in a sentence, the browser's own, or the same thing elsewhere is large enough. */
  exempt: boolean;
}
export const isSmall = (r: Rect): boolean => r.w < TARGET - 0.5 || r.h < TARGET - 0.5;

/** Targets that are small and have no room around: with the closest neighbour, and how far the edges are apart. */
export function crowded(targets: readonly Target[]): { index: number; neighbour: number; gap: number }[] {
  const middle = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const outside = (n: number, from: number, size: number) => Math.max(from - n, 0, n - from - size);
  const out: { index: number; neighbour: number; gap: number }[] = [];
  targets.forEach((t, index) => {
    if (t.exempt || !isSmall(t.rect)) return;
    const c = middle(t.rect);
    let worst: { neighbour: number; gap: number } | null = null;
    targets.forEach((other, neighbour) => {
      if (neighbour === index || t.related.includes(neighbour)) return;
      const o = middle(other.rect);
      const near = Math.hypot(outside(c.x, other.rect.x, other.rect.w), outside(c.y, other.rect.y, other.rect.h)) < TARGET / 2 - 0.5;
      if (!near && !(isSmall(other.rect) && Math.hypot(o.x - c.x, o.y - c.y) < TARGET - 0.5)) return;
      const gap = Math.hypot(Math.max(other.rect.x - t.rect.x - t.rect.w, t.rect.x - other.rect.x - other.rect.w, 0), Math.max(other.rect.y - t.rect.y - t.rect.h, t.rect.y - other.rect.y - other.rect.h, 0));
      if (!worst || gap < worst.gap) worst = { neighbour, gap };
    });
    if (worst) out.push({ index, ...(worst as { neighbour: number; gap: number }) });
  });
  return out;
}

// Order of focus --------------------------------------------------------------

/** Going from one place to the next goes back: up in the same column, or left in the same row. */
export function goesBack(from: Rect, to: Rect): boolean {
  const shared = (a: number, b: number, c: number, d: number) => Math.min(a + b, c + d) - Math.max(a, c);
  const sameRow = shared(from.y, from.h, to.y, to.h) > Math.min(from.h, to.h) * 0.6;
  const sameColumn = shared(from.x, from.w, to.x, to.w) > Math.min(from.w, to.w) * 0.6;
  return (sameRow && to.x + to.w <= from.x + 1) || (sameColumn && !sameRow && to.y + to.h <= from.y + 1);
}

// Findings --------------------------------------------------------------------

/** Rules, the most important first: what stops someone comes before what makes it harder. */
export const RULES = ["trap", "unreachable", "control-name", "lost-focus", "cut", "contrast", "overlap", "focus", "target", "large-cut", "large-overlap", "image-name", "order", "part-contrast", "colour-only"] as const;
export type Rule = (typeof RULES)[number];

export interface Problem {
  check: A11yCheck | "colour";
  rule: Rule;
  /** Problems with the same rule and cause are one finding. */
  cause: string;
  /** What is wrong, with its numbers. */
  problem: string;
  fix: string;
  /** To tell the worst one of a finding: lower is worse. */
  value: number;
  element: { selector: string; name: string };
  /** In CSS px of the page. */
  rects: Rect[];
}
export interface A11yFinding extends Pick<Problem, "check" | "rule" | "problem" | "fix"> {
  id: number;
  /** Elements in the view that has the most of them. */
  count: number;
  elements: Problem["element"][];
  /** Others have better numbers than the ones given. */
  varies: boolean;
  views: { view: number; rects: Rect[] }[];
}

export function mergeProblems(perView: readonly (readonly Problem[])[]): A11yFinding[] {
  const found = new Map<string, A11yFinding & { worst: number }>();
  perView.forEach((problems, view) => {
    const here = new Map<string, number>();
    for (const p of [...problems].sort((a, b) => a.value - b.value)) {
      const key = `${p.rule}|${p.cause}`;
      let f = found.get(key);
      if (!f) found.set(key, (f = { id: 0, check: p.check, rule: p.rule, problem: p.problem, fix: p.fix, count: 0, elements: [], varies: false, views: [], worst: p.value }));
      if (p.problem !== f.problem) f.varies = true;
      if (p.value < f.worst) [f.worst, f.problem, f.fix] = [p.value, p.problem, p.fix];
      if (!f.elements.some((e) => e.selector === p.element.selector && e.name === p.element.name)) f.elements.push(p.element);
      here.set(key, (here.get(key) ?? 0) + 1);
      f.count = Math.max(f.count, here.get(key)!);
      const at = f.views.find((v) => v.view === view);
      if (at) at.rects.push(...p.rects);
      else f.views.push({ view, rects: [...p.rects] });
    }
  });
  const order = (r: Rule) => RULES.indexOf(r);
  return [...found.values()]
    .sort((p, q) => order(p.rule) - order(q.rule) || (p.rule === "contrast" || p.rule === "part-contrast" ? p.worst - q.worst : 0) || q.count * q.views.length - p.count * p.views.length)
    .map(({ worst: _worst, ...f }, i) => ({ ...f, id: i + 1 }));
}

// Colour blindness, only when asked -------------------------------------------

export const VISION = [
  { id: "protanopia", name: "without red (protanopia)" },
  { id: "deuteranopia", name: "without green (deuteranopia)" },
  { id: "tritanopia", name: "without blue (tritanopia)" },
] as const;

/** Machado, Oliveira and Fernandes 2009, full severity, on linear RGB: the numbers Chromium simulates with. */
const MATRICES: Record<(typeof VISION)[number]["id"], number[][]> = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
export function simulate(c: Rgb, kind: (typeof VISION)[number]["id"]): Rgb {
  const linear = c.map((n) => (n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4));
  return MATRICES[kind].map((row) => {
    const n = Math.min(1, Math.max(0, row.reduce((sum, k, i) => sum + k * linear[i]!, 0)));
    return 255 * (n <= 0.0031308 ? n * 12.92 : 1.055 * n ** (1 / 2.4) - 0.055);
  }) as unknown as Rgb;
}
