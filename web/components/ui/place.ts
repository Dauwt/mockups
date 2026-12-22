export type Side = "top" | "right" | "bottom" | "left";
export type Align = "start" | "center" | "end";

const MARGIN = 8;
const OPPOSITE: Record<Side, Side> = { top: "bottom", bottom: "top", left: "right", right: "left" };

/**
 * Puts a fixed element beside another one: on the other side when it fits better there, always inside the window, and
 * no taller than the room it has. Its `transform-origin` becomes the point that touches the anchor.
 */
export function place(el: HTMLElement, anchor: Element, side: Side, align: Align, gap = 6) {
  const a = anchor.getBoundingClientRect();
  el.style.maxHeight = ""; // Back to what the stylesheet allows, to measure.
  const w = el.offsetWidth;
  const full = el.offsetHeight;
  const room: Record<Side, number> = { top: a.top - gap - MARGIN, bottom: innerHeight - a.bottom - gap - MARGIN, left: a.left - gap - MARGIN, right: innerWidth - a.right - gap - MARGIN };
  const upright = side === "top" || side === "bottom";
  const other = OPPOSITE[side];
  const at = room[side] < (upright ? full : w) && room[other] > room[side] ? other : side;

  const h = Math.min(full, Math.max(80, upright ? room[at] : innerHeight - MARGIN * 2));
  if (h < full) el.style.maxHeight = `${h}px`;
  const along = (start: number, size: number, own: number) => (align === "start" ? start : align === "end" ? start + size - own : start + (size - own) / 2);
  const within = (value: number, own: number, window: number) => Math.round(Math.max(MARGIN, Math.min(value, window - own - MARGIN)));
  const x = within(upright ? along(a.left, a.width, w) : at === "right" ? a.right + gap : a.left - gap - w, w, innerWidth);
  const y = within(upright ? (at === "bottom" ? a.bottom + gap : a.top - gap - h) : along(a.top, a.height, h), h, innerHeight);
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));
  el.style.transformOrigin = `${clamp(a.left + a.width / 2 - x, w)}px ${clamp(a.top + a.height / 2 - y, h)}px`;
  el.dataset.side = at;
}

/** Lays out a panel that isn't shown yet, so it can be measured, without a trace of it on screen or in its animation. */
export function measured(el: HTMLElement, measure: () => void) {
  el.style.cssText += "transition: none; visibility: hidden; display: block;";
  measure();
  el.style.display = "";
  void el.offsetWidth; // Settles as hidden, so the opening animation starts from there.
  el.style.transition = el.style.visibility = "";
}

/** Keeps calling `move` while the window or anything around the anchor scrolls or changes size. */
export function follow(el: HTMLElement, move: () => void) {
  const onScroll = (e: Event) => {
    if (!el.contains(e.target as Node)) move();
  };
  const size = new ResizeObserver(move);
  size.observe(el);
  window.addEventListener("scroll", onScroll, { capture: true, passive: true });
  window.addEventListener("resize", move);
  return () => {
    size.disconnect();
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", move);
  };
}

/** Part of the element can be seen: it's in the window and not scrolled out of its container. */
export function inView(el: Element) {
  const r = el.getBoundingClientRect();
  let [top, bottom, left, right] = [0, innerHeight, 0, innerWidth];
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (getComputedStyle(p).overflow === "visible") continue;
    const c = p.getBoundingClientRect();
    [top, bottom, left, right] = [Math.max(top, c.top), Math.min(bottom, c.bottom), Math.max(left, c.left), Math.min(right, c.right)];
  }
  return r.bottom > top && r.top < bottom && r.right > left && r.left < right;
}
