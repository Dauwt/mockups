/** The maths of the canvas: where the content is, and how it moves. No React and no DOM; times are in milliseconds. */

/** A point `p` of the content is drawn at `p * scale + (x, y)`. */
export interface View {
  x: number;
  y: number;
  /** 1 is real size. */
  scale: number;
}
export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const MIN_SCALE = 0.05;
const MAX_SCALE = 4;
const STOPS = [0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/** How long momentum and glides take to fade: after this time, 37% is left. */
const COAST = 190;
const GLIDE = 65;
/** Stiffness of the pull back into bounds, per millisecond. */
const SPRING = 0.016;
/** Slower than this is standing still, in pixels per millisecond. */
const STILL = 0.02;
const RESISTANCE = 0.55;
/** Part of the canvas that content must keep covering. */
const KEEP = 0.25;

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Everything visible and centred in the space the inset leaves, never larger than real size. */
export function fitView(content: Size, area: Size, inset: Inset): View {
  const width = Math.max(1, area.width - inset.left - inset.right);
  const height = Math.max(1, area.height - inset.top - inset.bottom);
  const scale = Math.min(1, width / content.width, height / content.height);
  return { scale, x: inset.left + (width - content.width * scale) / 2, y: inset.top + (height - content.height * scale) / 2 };
}

/** One part of the content fitted instead of all of it. */
export function focusView(part: Point & Size, area: Size, inset: Inset): View {
  const { scale, x, y } = fitView(part, area, inset);
  return { scale, x: x - part.x * scale, y: y - part.y * scale };
}

/** `fitted` is the scale that shows everything: zooming out always reaches it. */
export const clampScale = (scale: number, fitted = MIN_SCALE) => clamp(scale, Math.min(MIN_SCALE, fitted), MAX_SCALE);

/** Zooms so that what is under `point` stays there. */
export function zoomAt(view: View, point: Point, scale: number): View {
  const ratio = scale / view.scale;
  return { scale, x: point.x - (point.x - view.x) * ratio, y: point.y - (point.y - view.y) * ratio };
}

/** The next familiar zoom level up or down. */
export function nextStop(scale: number, direction: 1 | -1): number {
  const stop = direction > 0 ? STOPS.find((s) => s > scale * 1.01) : STOPS.findLast((s) => s < scale * 0.99);
  return stop ?? scale;
}

/** One step of a smooth move. The scale leads and the position follows it, so a zoom keeps its fixed point throughout. */
export function glide(view: View, target: View, dt: number): View {
  const left = Math.exp(-dt / GLIDE);
  const scale = target.scale * (view.scale / target.scale) ** left;
  const span = target.scale - view.scale;
  const done = Math.abs(span) < 1e-6 ? 1 - left : (scale - view.scale) / span;
  const next = { scale, x: view.x + (target.x - view.x) * done, y: view.y + (target.y - view.y) * done };
  const near = Math.abs(target.x - next.x) < 0.3 && Math.abs(target.y - next.y) < 0.3 && Math.abs(target.scale / scale - 1) < 0.0005;
  return near ? target : next;
}

// Bounds ------------------------------------------------------------------------

export type Range = [min: number, max: number];

/** Where the content's edge may be along one axis: a part of the content always stays in view. */
export function range(content: number, area: number): Range {
  const keep = Math.min(area * KEEP, content);
  return [keep - content, area - keep];
}
export function ranges(scale: number, content: Size, area: Size): { x: Range; y: Range } {
  return { x: range(content.width * scale, area.width), y: range(content.height * scale, area.height) };
}
export function contain(view: View, content: Size, area: Size): View {
  const { x, y } = ranges(view.scale, content, area);
  return { scale: view.scale, x: clamp(view.x, ...x), y: clamp(view.y, ...y) };
}

/** Past a bound, the content follows the finger less and less, and never by more than `area`. */
export function resist(at: number, [min, max]: Range, area: number): number {
  const over = at - clamp(at, min, max);
  return at - over + Math.sign(over) * area * (1 - 1 / ((Math.abs(over) * RESISTANCE) / area + 1));
}
/** The finger's position for a resisted one, so content can be caught while it springs back. */
export function unresist(at: number, [min, max]: Range, area: number): number {
  const over = at - clamp(at, min, max);
  const share = Math.min(0.99, Math.abs(over) / area);
  return at - over + (Math.sign(over) * area * (1 / (1 - share) - 1)) / RESISTANCE;
}

// Momentum ----------------------------------------------------------------------

export interface Sample extends Point {
  time: number;
}
const WINDOW = 100;

/** Speed at release, from the last moments of the drag. A finger that rested first has none. */
export function velocity(samples: Sample[], now: number): Point {
  const recent = samples.filter((s) => now - s.time <= WINDOW);
  const first = recent[0];
  const last = recent.at(-1);
  if (!first || !last || last.time - first.time < 8) return { x: 0, y: 0 };
  const time = now - first.time;
  return { x: (last.x - first.x) / time, y: (last.y - first.y) / time };
}

/**
 * One step of free movement along an axis. Inside the range the speed fades; outside, a critically damped spring pulls
 * it back. Both are solved exactly, so the frame rate doesn't change the path. A speed of 0 means it has stopped.
 */
export function coast(at: number, speed: number, [min, max]: Range, dt: number): [at: number, speed: number] {
  if (at >= min && at <= max) {
    const edge = speed > 0 ? max : min;
    const reach = speed * COAST;
    const time = Math.abs(reach) > Math.abs(edge - at) ? -COAST * Math.log(1 - (edge - at) / reach) : Infinity;
    if (time >= dt) {
      const left = Math.exp(-dt / COAST);
      return [at + reach * (1 - left), Math.abs(speed * left) < STILL ? 0 : speed * left];
    }
    at = edge;
    speed *= Math.exp(-time / COAST);
    dt -= time;
  }
  const edge = clamp(at, min, max);
  const over = at - edge;
  const pull = speed + SPRING * over;
  const left = Math.exp(-SPRING * dt);
  const now = (over + pull * dt) * left;
  const then = (speed - SPRING * pull * dt) * left;
  return Math.abs(now) < 0.3 && Math.abs(then) < STILL ? [edge, 0] : [edge + now, then];
}
