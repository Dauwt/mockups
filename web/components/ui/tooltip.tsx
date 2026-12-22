"use client";
/** Names a control on hover or keyboard focus. Sits in the top layer, so nothing clips it. */
import { useEffect, useRef, type ReactNode } from "react";
import { Kbd } from "./kbd.tsx";
import { place, type Side } from "./place.ts";
import styles from "./tooltip.module.css";

const DELAY = 450;
/** After one tooltip, the next control shows its own at once for this long. */
const WARM = 400;

let hideShown: (() => void) | null = null;
let hiddenAt = -Infinity;
let last: HTMLElement | null = null;

export function Tooltip({ label, shortcut, side = "bottom", disabled = false, when, children }: { label: ReactNode; shortcut?: string; side?: Side; disabled?: boolean; /** Asked just before it shows, for labels that are only sometimes needed. */ when?: (control: Element) => boolean; children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = useRef<() => void>(undefined);

  const hide = () => {
    clearTimeout(timer.current);
    stop.current?.();
  };
  const open = (warm: boolean) => {
    const at = anchor.current?.firstElementChild ?? anchor.current;
    const el = tip.current;
    if (!at?.isConnected || !el || el.matches(":popover-open") || at.getAttribute("aria-expanded") === "true" || when?.(at) === false) return;
    hideShown?.();
    if (warm) last?.setAttribute("data-warm", ""); // Cuts its fade short.
    el.toggleAttribute("data-warm", warm);
    last = el;
    el.showPopover();
    place(el, at, side, "center", 7);
    const gone = new AbortController();
    stop.current = () => {
      stop.current = undefined;
      hideShown = null;
      hiddenAt = performance.now();
      el.removeAttribute("data-warm");
      gone.abort();
      if (el.matches(":popover-open")) el.hidePopover();
    };
    hideShown = stop.current;
    // Whatever moves the control or takes over the screen ends it.
    window.addEventListener("scroll", hide, { capture: true, passive: true, signal: gone.signal });
    window.addEventListener("resize", hide, { signal: gone.signal });
    window.addEventListener("keydown", hide, { capture: true, signal: gone.signal });
  };
  const show = (delay: number) => {
    clearTimeout(timer.current);
    if (disabled) return;
    const warm = hideShown !== null || performance.now() - hiddenAt < WARM;
    if (warm || !delay) open(warm);
    else timer.current = setTimeout(() => open(false), delay);
  };
  useEffect(() => hide, []);
  return (
    <span className={styles.anchor} ref={anchor} onPointerEnter={(e) => e.pointerType === "mouse" && show(DELAY)} onPointerLeave={hide} onPointerDown={hide} onFocus={(e) => e.target.matches(":focus-visible") && show(0)} onBlur={hide}>
      {children}
      <span ref={tip} popover="manual" role="tooltip" className={styles.tip}>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </span>
    </span>
  );
}
