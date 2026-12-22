"use client";
import { useEffect, useRef, useState } from "react";
import { cx } from "../ui/cx.ts";
import styles from "./clamp.module.css";

/** Two lines of a text that may be long, with the rest one click away. */
export function Clamp({ children }: { children: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const resize = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 1));
    resize.observe(el);
    return () => resize.disconnect();
  }, [open, children]);
  return (
    <>
      <span ref={ref} className={cx(styles.text, !open && styles.short)}>
        {children}
      </span>
      {(long || open) && (
        <button type="button" className={styles.more} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show more"}
        </button>
      )}
    </>
  );
}
