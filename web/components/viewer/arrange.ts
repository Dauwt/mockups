"use client";
/** Decides how devices are placed so they are shown as large as the canvas allows. */
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { isSliding } from "../ui/slide.ts";

export interface Size {
  width: number;
  height: number;
}
export interface Placed extends Size {
  /** Zoom at which this fits the area it was made for. */
  scale: number;
  /** Where each item goes, in the order they came. */
  at: { left: number; top: number }[];
  /** Changes when the arrangement does. */
  key: string;
}
/** Space between items, in pixels on screen. */
interface Gap {
  x: number;
  y: number;
}
/** Another row has to make things this much larger, because one row is easier to read. */
const WORTH_A_ROW = 1.2;

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** Every way to break a list into consecutive rows. */
function breaks<T>(items: T[]): T[][][] {
  if (items.length < 2) return [[items]];
  const [first, ...rest] = items;
  return breaks(rest).flatMap(([row, ...others]) => [[[first!, ...row!], ...others], [[first!], row!, ...others]]);
}

/** Places items in centred rows that share a baseline. */
export function pack(items: Size[], area: Size, gap: Gap): Placed {
  let best = { rows: [items], scale: 0, score: 0 };
  // Beyond a handful of devices, one row; the ways to break them double with each one.
  for (const rows of items.length > 7 ? [[items]] : breaks(items)) {
    const widest = Math.min(...rows.map((r) => (area.width - gap.x * (r.length - 1)) / sum(r.map((i) => i.width))));
    const tallest = (area.height - gap.y * (rows.length - 1)) / sum(rows.map((r) => Math.max(...r.map((i) => i.height))));
    const scale = Math.max(0.02, Math.min(1, widest, tallest));
    const score = scale / WORTH_A_ROW ** (rows.length - 1);
    if (score > best.score) best = { rows, scale, score };
  }
  const { rows, scale } = best;
  const x = gap.x / scale;
  const widths = rows.map((r) => sum(r.map((i) => i.width)) + x * (r.length - 1));
  const width = Math.max(...widths);
  const at: Placed["at"] = [];
  let top = 0;
  rows.forEach((row, n) => {
    const height = Math.max(...row.map((i) => i.height));
    let left = (width - widths[n]!) / 2;
    for (const item of row) {
      at.push({ left, top: top + height - item.height });
      left += item.width + x;
    }
    top += height + gap.y / scale;
  });
  return { width, height: top - gap.y / scale, scale, at, key: rows.map((r) => r.length).join("+") };
}

export interface Grid {
  columns: number;
  scale: number;
  groups: Placed[];
}

/** Places groups of items in a grid, all at the same zoom. */
export function packGroups(groups: Size[][], area: Size, gap: Gap, inner: Gap): Grid {
  let best: Grid = { columns: 1, scale: 0, groups: [] };
  for (let columns = 1; columns <= groups.length; columns++) {
    const rows = Math.ceil(groups.length / columns);
    const cell = { width: (area.width - gap.x * (columns - 1)) / columns, height: (area.height - gap.y * (rows - 1)) / rows };
    if (cell.width <= 0 || cell.height <= 0) continue;
    const placed = groups.map((g) => pack(g, cell, inner));
    const scale = Math.min(...placed.map((p) => p.scale));
    if (scale > best.scale) best = { columns, scale, groups: placed };
  }
  return best;
}

/** The size of an element, updated once it has settled, so panels can slide without moving the mockups about. */
export function useSettledSize(paused = false): [ref: RefObject<HTMLDivElement | null>, size: Size] {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 900, height: 700 });
  const hold = useRef(paused);
  hold.current = paused;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => (isSliding() ? later() : measure()), 80);
    };
    const measure = () => hold.current || setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const observer = new ResizeObserver(later);
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);
  return [ref, size];
}
