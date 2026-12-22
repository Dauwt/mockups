"use client";
import { startTransition, useLayoutEffect, useOptimistic, useRef, type ReactNode } from "react";
import { cx } from "./cx.ts";
import { Icon, type IconName } from "./icon.tsx";
import styles from "./segmented.module.css";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: IconName;
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Picks one of a few options that are all worth seeing. For more than four, use a Menu. */
export function Segmented<T extends string>({ label, value: given, options, onChange, wide }: { label: string; value: T; options: readonly SegmentOption<T>[]; onChange: (value: T) => void; wide?: boolean }) {
  // The choice shows at once, also when what it changes takes a moment to appear.
  const [value, pick] = useOptimistic(given);
  const choose = (next: T) =>
    startTransition(() => {
      pick(next);
      onChange(next);
    });
  const group = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const radios = () => [...(group.current?.querySelectorAll<HTMLElement>("[role=radio]") ?? [])];

  /** Puts the thumb under the selected option. It slides there only when the choice changed, not when the layout did. */
  const settle = (slide: boolean) => {
    const [el, on] = [thumb.current, radios().find((r) => r.ariaChecked === "true")];
    if (!el || !on) return el?.style.removeProperty("width");
    if (!slide) el.style.transition = "none";
    el.style.width = `${on.offsetWidth}px`;
    el.style.translate = `${on.offsetLeft}px 0`;
    if (slide) return;
    void el.offsetWidth;
    el.style.transition = "";
  };
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => settle(false));
    for (const el of [group.current!, ...radios()]) observer.observe(el);
    settle(false);
    group.current!.dataset.ready = "";
    return () => observer.disconnect();
  }, [options.length]);
  useLayoutEffect(() => void settle(true), [value]);

  return (
    <div
      ref={group}
      role="radiogroup"
      data-glide
      aria-label={label}
      className={cx(styles.group, wide && styles.wide)}
      onKeyDown={(e) => {
        const by = STEP[e.key];
        if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        e.stopPropagation();
        const next = (options.findIndex((o) => o.value === value) + by + options.length) % options.length;
        choose(options[next]!.value);
        radios()[next]?.focus();
      }}
    >
      <span ref={thumb} className={styles.thumb} aria-hidden />
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} onClick={() => o.value !== value && choose(o.value)}>
          {o.icon && <Icon name={o.icon} size={14} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
