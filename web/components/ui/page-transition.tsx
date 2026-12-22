"use client";
/**
 * How one page becomes the next: the content cross-fades with a slight move in the direction travelled, while the
 * sidebar stays. Only navigations made with `NavLink` or `useNavigate()` animate, because they carry a `Move`; live
 * refreshes, query changes and the browser's back and forward show their result at once.
 */
import { usePathname } from "next/navigation";
import { ViewTransition, type ReactNode } from "react";
import type { SetRef } from "@core/library.ts";
import { MOVES, placeOf } from "@/lib/travel.ts";

const on = (style: (move: string) => string) => ({ ...Object.fromEntries(MOVES.map((m) => [m, style(m)])), default: "none" });
const PAGE = on((move) => `page ${move}`);
const MORPH = on(() => "morph");

/** A frame this late means the computer can't keep up, and the animation is dropped. */
const LATE = 90;
const FRAMES = 6;

/** Ends the running animation and shows its result. */
export const skipTransition = () => document.activeViewTransition?.skipTransition();

function dropWhenSlow() {
  const transition = document.activeViewTransition;
  if (!transition) return;
  let last = 0;
  let left = FRAMES;
  const frame = (now: number) => {
    if (document.activeViewTransition !== transition) return;
    if (last && now - last > LATE) return transition.skipTransition();
    last = now;
    if (left-- > 0) requestAnimationFrame(frame);
  };
  transition.ready.then(() => requestAnimationFrame(frame), () => {});
}

/**
 * The browser would glide the old page to where the new one is, however far it was scrolled. Pages don't move like
 * that: the old one fades where it was, and the new one is in its place from the start.
 */
function stayInPlace() {
  const root = document.documentElement;
  for (const glide of root.getAnimations({ subtree: true })) {
    const effect = glide.effect as KeyframeEffect | null;
    // A page of several elements is `page`, `page_1` and so on.
    const name = glide instanceof CSSAnimation && /^::view-transition-group\((page(?:_\d+)?)\)$/.exec(effect?.pseudoElement ?? "")?.[1];
    const from = effect?.getKeyframes()[0]?.transform;
    if (!name || typeof from !== "string") continue;
    glide.cancel();
    const was = new DOMMatrix(from);
    const is = new DOMMatrix(getComputedStyle(root, `::view-transition-group(${name})`).transform);
    const by = `${was.e - is.e}px ${was.f - is.f}px`;
    root.animate({ translate: [by, by] }, { duration: 1000, fill: "both", pseudoElement: `::view-transition-old(${name})` }).finish();
  }
}

/** Goes around the content of a layout, in a `template.tsx`. */
export function PageTransition({ children }: { children: ReactNode }) {
  const place = placeOf(usePathname());
  return (
    // The name pairs the old and the new page even when their layouts differ.
    <ViewTransition
      key={place}
      name="page"
      share={PAGE}
      default="none"
      onShare={() => {
        stayInPlace();
        dropWhenSlow();
      }}
    >
      {children}
    </ViewTransition>
  );
}

/** Names for `Morph`. A preview and the screen it opens use the same one. */
export const morphName = {
  set: (ref: SetRef) => `set-${ref.project}-${ref.set}`,
  page: (ref: SetRef, page: string) => `page-${ref.project}-${ref.set}-${page}`,
};

/**
 * Turns a preview into the screen it opens. Wrap the picture of the card and the picture on the screen:
 *
 *     <Morph name={morphName.page(ref, page.id)}><Preview … /></Morph>      in the card
 *     <Morph name={morphName.page(ref, page.id)}><CanvasFrame … /></Morph>  on the screen
 *
 * - The child is one element that clips its content, because its box is what moves.
 * - A name can be on screen only once. Where the same thing shows twice, give one of them `name={null}`.
 * - Both sides must be in view and in the first render of their page, not added after measuring. Otherwise the page
 *   simply cross-fades.
 * - Mockups are iframes: the picture that leaves covers the new one until it has had time to paint.
 */
export function Morph({ name, children }: { name: string | null; children: ReactNode }) {
  if (!name) return children;
  return (
    <ViewTransition name={name} share={MORPH} default="none">
      {children}
    </ViewTransition>
  );
}
