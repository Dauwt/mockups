/** Moves the content of one canvas. The view lives here and goes straight to the DOM, so a frame costs no rendering. */
import { isSliding } from "../ui/slide.ts";
import { clampScale, coast, contain, fitView, focusView, glide, nextStop, ranges, resist, unresist, zoomAt, type Inset, type Point, type Size, type View } from "./view.ts";

/** Still for this long means at rest: the content is drawn sharply again. */
const REST = 140;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export class Camera {
  /** A pointer is holding the content. */
  held = false;
  readonly root: HTMLElement;
  /** Called after every change on screen. */
  readonly moved = new Set<() => void>();
  #content: HTMLElement;
  #onScale: (scale: number) => void;
  #inset: Inset;
  #view: View = { x: 0, y: 0, scale: 0 };
  #area: Size = { width: 0, height: 0 };
  #size: Size = { width: 0, height: 0 };
  /** The view is the fitted one, so it follows changes of size. */
  #fitted = true;
  /** Where a smooth move ends. */
  #target: View | null = null;
  /** Speed of free movement. */
  #speed: Point | null = null;
  #frame = 0;
  #last = 0;
  #rest: ReturnType<typeof setTimeout> | undefined;
  #shown = 0;

  constructor(root: HTMLElement, content: HTMLElement, inset: Inset, onScale: (scale: number) => void) {
    this.root = root;
    this.#content = content;
    this.#inset = inset;
    this.#onScale = onScale;
  }

  dispose() {
    this.#stop();
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    clearTimeout(this.#rest);
  }

  // Fitting ---------------------------------------------------------------------

  /** Fits at once, before the next paint. */
  reset() {
    this.#measure();
    if (!this.#ready) return;
    this.#stop();
    this.#fitted = true;
    this.#view = this.#fit();
    this.#write();
    this.#settle();
  }

  fit() {
    if (!this.#ready) return;
    this.#glideTo(this.#fit());
    this.#fitted = true;
  }

  /** Centres an element and zooms until it fills the space. `above` keeps room for what floats over it. */
  focus(el: Element, above = 0) {
    this.resized();
    if (!this.#ready) return;
    const r = el.getBoundingClientRect();
    const { x, y } = this.toLocal({ x: r.left, y: r.top });
    const { scale, ...at } = this.#view;
    const part = { x: (x - at.x) / scale, y: (y - at.y) / scale, width: r.width / scale, height: r.height / scale };
    this.#glideTo(focusView(part, this.#area, { ...this.#inset, top: this.#inset.top + above }));
  }

  setInset(inset: Inset) {
    this.#inset = inset;
    if (this.#fitted) this.reset();
  }

  /** The canvas or its content changed size: stays fitted, or keeps what is in the centre there. */
  resized() {
    const before = this.#area;
    const size = this.#size;
    const wasReady = this.#ready && this.#view.scale > 0;
    this.#measure();
    if (!this.#ready) return;
    if (!wasReady) return this.reset();
    if (before.width === this.#area.width && before.height === this.#area.height && size.width === this.#size.width && size.height === this.#size.height) return;
    if (this.#fitted) {
      if (this.#target) this.#target = this.#fit();
      else this.#view = this.#fit();
    } else {
      const dx = (this.#area.width - before.width) / 2;
      const dy = (this.#area.height - before.height) / 2;
      const shift = (v: View): View => ({ scale: v.scale, x: v.x + dx, y: v.y + dy });
      this.#view = shift(this.#view);
      if (this.#target) this.#target = shift(this.#target);
    }
    this.#write();
    this.#moving();
  }

  // Zooming and panning ---------------------------------------------------------

  /** Without a point, around the centre. */
  zoomTo(scale: number, point: Point = { x: this.#area.width / 2, y: this.#area.height / 2 }, smooth = true) {
    if (!this.#ready) return;
    const to = clampScale(scale, this.#fit().scale);
    if (smooth) this.#glideTo(contain(zoomAt(this.#target ?? this.#view, point, to), this.#size, this.#area));
    else this.#moveTo(zoomAt(this.#view, point, to));
  }
  zoomBy(factor: number, point: Point, smooth: boolean) {
    this.zoomTo((smooth && this.#target ? this.#target : this.#view).scale * factor, point, smooth);
  }
  zoomStep(direction: 1 | -1) {
    this.zoomTo(nextStop((this.#target ?? this.#view).scale, direction));
  }

  /** Moves by an amount and stops at the bounds. */
  panBy(dx: number, dy: number, smooth: boolean) {
    if (!this.#ready) return;
    const from = this.#target ?? this.#view;
    const { x, y } = ranges(from.scale, this.#size, this.#area);
    // From outside the bounds it can only come back.
    const step = (at: number, by: number, [min, max]: [number, number]) => Math.min(Math.max(max, at), Math.max(Math.min(min, at), at + by));
    const to = { scale: from.scale, x: step(from.x, dx, x), y: step(from.y, dy, y) };
    if (smooth || this.#target) this.#glideTo(to);
    else this.#moveTo(to);
  }

  /** Brings an element into view, in the middle, unless it's there already. */
  reveal(el: Element) {
    const { x, y } = this.toLocal({ x: 0, y: 0 });
    const r = el.getBoundingClientRect();
    const [left, top] = [r.left + x, r.top + y];
    const { width, height } = this.#area;
    if (left < width && left + r.width > 0 && top < height && top + r.height > 0 && ((left >= 0 && left + r.width <= width) || r.width > width) && ((top >= 0 && top + r.height <= height) || r.height > height)) return;
    this.#glideTo({ scale: this.#view.scale, x: this.#view.x + (width - r.width) / 2 - left, y: this.#view.y + (height - r.height) / 2 - top });
  }

  /** From the window's coordinates to the canvas's. */
  toLocal(point: Point): Point {
    const r = this.root.getBoundingClientRect();
    return { x: point.x - r.left, y: point.y - r.top };
  }

  // Dragging --------------------------------------------------------------------

  /** Stops momentum under a finger. False when there was none. */
  catch(): boolean {
    const moving = this.#speed !== null && Math.hypot(this.#speed.x, this.#speed.y) > 0;
    this.#speed = null;
    return moving;
  }

  /** Follows a drag, and a pinch when the distance between the fingers changed by `factor`. */
  drag(from: Point, to: Point, factor = 1) {
    if (!this.#ready) return;
    const { width, height } = this.#area;
    const before = ranges(this.#view.scale, this.#size, this.#area);
    const free = { scale: this.#view.scale, x: unresist(this.#view.x, before.x, width), y: unresist(this.#view.y, before.y, height) };
    const next = zoomAt(free, from, clampScale(free.scale * factor, this.#fit().scale));
    const after = ranges(next.scale, this.#size, this.#area);
    this.#moveTo({ scale: next.scale, x: resist(next.x + to.x - from.x, after.x, width), y: resist(next.y + to.y - from.y, after.y, height) });
  }

  /** Lets go: carries on at this speed, and comes back when it's out of bounds. */
  release(speed: Point) {
    this.held = false;
    if (!this.#ready || this.#target) return;
    if (still()) speed = { x: 0, y: 0 };
    if (Math.hypot(speed.x, speed.y) > 0.05 || this.#outside()) this.#coast(speed);
    else if (this.root.dataset.moving !== undefined) this.#moving();
  }

  // Moving ----------------------------------------------------------------------

  get #ready() {
    return this.#area.width > 0 && this.#area.height > 0 && this.#size.width > 0 && this.#size.height > 0;
  }
  #measure() {
    this.#area = { width: this.root.clientWidth, height: this.root.clientHeight };
    this.#size = { width: this.#content.offsetWidth, height: this.#content.offsetHeight };
  }
  #fit = () => fitView(this.#size, this.#area, this.#inset);
  #outside() {
    const inside = contain(this.#view, this.#size, this.#area);
    return Math.abs(inside.x - this.#view.x) > 0.5 || Math.abs(inside.y - this.#view.y) > 0.5;
  }

  #stop() {
    this.#target = null;
    this.#speed = null;
  }
  #moveTo(view: View) {
    this.#stop();
    this.#fitted = false;
    this.#view = view;
    this.#request();
  }
  #glideTo(target: View) {
    if (still()) return this.#moveTo(target);
    this.#speed = null;
    this.#fitted = false;
    this.#target = target;
    this.#request();
  }
  #coast(speed: Point) {
    if (still()) return this.#moveTo(contain(this.#view, this.#size, this.#area));
    this.#speed = speed;
    this.#request();
  }

  #request() {
    this.#moving();
    if (this.#frame) return;
    this.#last = performance.now();
    this.#frame = requestAnimationFrame(this.#tick);
  }
  #tick = (now: number) => {
    this.#frame = 0;
    const dt = Math.min(100, Math.max(0, now - this.#last));
    this.#last = Math.max(now, this.#last);
    if (this.#target) {
      this.#view = glide(this.#view, this.#target, dt);
      if (this.#view === this.#target) this.#target = null;
    } else if (this.#speed) {
      const bounds = ranges(this.#view.scale, this.#size, this.#area);
      const [x, vx] = coast(this.#view.x, this.#speed.x, bounds.x, dt);
      const [y, vy] = coast(this.#view.y, this.#speed.y, bounds.y, dt);
      this.#view = { scale: this.#view.scale, x, y };
      this.#speed = vx || vy || this.#outside() ? { x: vx, y: vy } : null;
    }
    this.#write();
    this.#moving();
    if (this.#target || this.#speed) this.#frame = requestAnimationFrame(this.#tick);
  };

  /** While it moves, the content is one picture that the GPU moves. At rest it's drawn again, sharp at its new size. */
  #moving() {
    this.root.dataset.moving = "";
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => {
      if (this.held || this.#target || this.#speed) return;
      if (isSliding()) return this.#moving(); // Drawing it again would hold up the slide.
      if (this.#outside()) return this.#coast({ x: 0, y: 0 });
      this.#settle();
    }, REST);
  }
  #settle() {
    delete this.root.dataset.moving;
    const dpr = devicePixelRatio || 1;
    const snap = (n: number) => Math.round(n * dpr) / dpr;
    this.#view = { scale: this.#view.scale, x: snap(this.#view.x), y: snap(this.#view.y) };
    this.#write();
    this.#onScale(this.#view.scale);
  }

  #write() {
    const { x, y, scale } = this.#view;
    const { style } = this.#content;
    style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    this.root.dataset.ready = "";
    for (const listener of this.moved) listener();
    if (scale === this.#shown) return;
    style.setProperty("--canvas-scale", String(scale));
    // The readout only shows whole percents.
    if (Math.round(scale * 100) !== Math.round(this.#shown * 100)) this.#onScale(scale);
    this.#shown = scale;
  }
}
