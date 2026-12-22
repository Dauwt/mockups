/**
 * Moves the side panels without laying the page out on every frame. While a panel slides over it, the page keeps the layout
 * it has without the panel; what is marked `data-glide` travels to where it will be, on the graphics card, and the final
 * layout is applied when everything has arrived. Any change on the way starts from what is on screen.
 *
 * - `data-glide` moves an element; `data-glide="size"` also grows or shrinks it, for pictures.
 * - Mark what is a unit on its own, such as a card or a toolbar, and not the box that holds many.
 * No React. `Slide` (slide-panel.tsx) calls it.
 */
export interface Panel {
  /** How wide it looks now. */
  width: () => number;
  /** The least and the most it can be. */
  closed: number;
  open: number;
  isOpen: () => boolean;
  /** Draws it at a width, from one to the other. */
  move: (from: number, to: number, timing: KeyframeAnimationOptions) => Animation[];
  /** On while the page has the layout without the panel. */
  hold: (on: boolean) => void;
}
export const panels = new Set<Panel>();
/** Canvases fit their content again at once when they are told. */
const canvases = new Set<() => void>();
export function onSlide(fit: () => void) {
  canvases.add(fit);
  return () => void canvases.delete(fit);
}

const now = new Set<Animation>();
/** A panel is on its way. */
export const isSliding = () => now.size > 0;

type Places = Map<HTMLElement, DOMRect>;
const measure = (): Places => new Map([...document.querySelectorAll<HTMLElement>("[data-glide]")].map((el) => [el, el.getBoundingClientRect()]));

export function stop() {
  for (const a of now) a.cancel();
  now.clear();
}
const seconds = (style: CSSStyleDeclaration, name: string) => parseFloat(style.getPropertyValue(name)) * (/ms\s*$/.test(style.getPropertyValue(name)) ? 1 : 1000);

let before: { places: Places; widths: Map<Panel, number> } | null = null;
/** Called before a panel changes: remembers where everything is on screen. */
export const look = () => (before ??= { places: measure(), widths: new Map([...panels].map((p) => [p, p.width()])) });

/** Called when the panel has its new state and nothing is painted yet. */
export function slide(easing: "--ease" | "--ease-out") {
  if (!before) return;
  const { places: from, widths } = before;
  before = null;
  stop();
  for (const p of panels) p.hold(false);
  // On a phone the panels are part of the page or a drawer.
  if (matchMedia("(max-width: 860px), (prefers-reduced-motion: reduce)").matches) return;

  const moving = [...panels].filter((p) => Math.abs((widths.get(p) ?? 0) - (p.isOpen() ? p.open : p.closed)) > 0.5);
  if (!moving.length) return;
  const fit = () => canvases.forEach((f) => f());
  fit();
  const final = measure();
  for (const p of moving) p.hold(true);
  let held = final;
  if (moving.some((p) => p.isOpen())) {
    fit();
    held = measure();
  }

  const style = getComputedStyle(document.documentElement);
  const timing: KeyframeAnimationOptions = { duration: seconds(style, "--t-slow"), easing: style.getPropertyValue(easing), fill: "both" };
  /** What the glide around an element already does to it, at the start and at the end. */
  const moves = new Map<Element, [DOMPointReadOnly, DOMPointReadOnly]>();
  const none = new DOMPointReadOnly();
  for (const [el, at] of held) {
    const [was, will] = [from.get(el), final.get(el)];
    const outer = moves.get(el.parentElement?.closest("[data-glide]") ?? el) ?? [none, none];
    if (!was?.width || !will?.width || !at.width) {
      moves.set(el, outer);
      continue;
    }
    const total = [new DOMPointReadOnly(was.x - at.x, was.y - at.y), new DOMPointReadOnly(will.x - at.x, will.y - at.y)] as const;
    moves.set(el, [...total]);
    const seen = [was, will].some((r) => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth);
    const own = total.map((p, i) => `${p.x - outer[i]!.x}px ${p.y - outer[i]!.y}px`);
    const size = el.dataset.glide === "size" ? [was.width / at.width, will.width / at.width] : [1, 1];
    if (!seen || (own.every((o) => o === "0px 0px") && size.every((s) => Math.abs(s - 1) < 0.001))) continue;
    // The canvas has a transform of its own, which comes after these and would be scaled with them.
    const { e, f } = el.style.transform ? new DOMMatrixReadOnly(el.style.transform) : { e: 0, f: 0 };
    const translate = [0, 1].map((i) => `${total[i]!.x - outer[i]!.x + e * (1 - size[i]!)}px ${total[i]!.y - outer[i]!.y + f * (1 - size[i]!)}px`);
    now.add(el.animate({ translate, ...(size.some((s) => s !== 1) ? { scale: size.map(String), transformOrigin: ["0 0", "0 0"] } : {}) }, timing));
  }
  for (const p of moving) for (const a of p.move(widths.get(p)!, p.isOpen() ? p.open : p.closed, timing)) now.add(a);
  const mine = [...now];
  void Promise.all(mine.map((a) => a.finished)).then(
    () => {
      stop();
      for (const p of panels) p.hold(false);
      fit();
    },
    () => {}, // Another slide took over from here.
  );
}
