"use client";
/**
 * Text that may take a fixed height at most. Longer text is cut with a fade and opens with "Show all". The button lies
 * on the cut part, so nothing moves when it appears.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "./button.tsx";
import styles from "./clamp.module.css";
import { cx } from "./cx.ts";

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

const scrollerOf = (el: Element): Element => {
  for (let at = el.parentElement; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) return at;
  return document.scrollingElement ?? document.documentElement;
};

export function Clamp({ children, className, what }: { children: ReactNode; className?: string; /** Names the text for screen readers: "Show all of …". */ what: string }) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Where the button was when the text was closed. It stays there while the text above it shrinks. */
  const hold = useRef<{ top: number; scroller: Element } | null>(null);
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState<number | null>(null);
  const [long, setLong] = useState(false);

  useBeforePaint(() => {
    const el = text.current!;
    const measure = () => {
      const limit = parseFloat(getComputedStyle(box.current!).getPropertyValue("--limit"));
      setHeight(el.offsetHeight);
      setLong(el.offsetHeight > limit + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Links in the part that is cut off can't be reached with the keyboard.
  useBeforePaint(() => {
    const edge = box.current!.getBoundingClientRect().top + parseFloat(getComputedStyle(box.current!).getPropertyValue("--limit"));
    for (const link of text.current!.querySelectorAll("a")) {
      if (long && !open && link.getBoundingClientRect().bottom > edge - (button.current?.offsetHeight ?? 0)) link.tabIndex = -1;
      else link.removeAttribute("tabindex");
    }
  });

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (hold.current && button.current) hold.current.scroller.scrollTop += button.current.getBoundingClientRect().top - hold.current.top;
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const toggle = () => {
    hold.current = open ? { top: button.current!.getBoundingClientRect().top, scroller: scrollerOf(box.current!) } : null;
    setOpen(!open);
  };
  return (
    <div
      ref={box}
      className={styles.box}
      data-long={long || undefined}
      data-open={(long && open) || undefined}
      style={height === null ? undefined : ({ "--full": `${height}px` } as CSSProperties)}
      onTransitionEnd={(e) => e.target === box.current && (hold.current = null)}
    >
      <div ref={text} className={cx(styles.text, className)}>
        {children}
      </div>
      {long && (
        <Button ref={button} variant="ghost" className={styles.more} aria-expanded={open} aria-label={`${open ? "Show less" : "Show all"} of ${what}`} onClick={toggle}>
          {open ? "Show less" : "Show all"}
        </Button>
      )}
    </div>
  );
}
