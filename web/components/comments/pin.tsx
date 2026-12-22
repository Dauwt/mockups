/** The mark of a comment: its number, everywhere it is shown. On a mockup it's a pin with a tip. */
import type { ComponentProps } from "react";
import { commentCount } from "@core/comment.ts";
import { cx } from "../ui/cx.ts";
import { Icon } from "../ui/icon.tsx";
import styles from "./pin.module.css";

export const NumberMark = ({ number, on = false }: { number: number; on?: boolean }) => (
  <span className={cx(styles.mark, on && styles.on)} aria-hidden>
    {number}
  </span>
);

/** How many comments something has. Nothing for none. */
export const CommentCount = ({ count, label = commentCount(count), className }: { count: number; label?: string; className?: string }) =>
  count > 0 ? (
    <span className={cx(styles.count, className)} role="img" aria-label={label} title={label}>
      <Icon name="comment" size={12} strokeWidth={2} />
      {count}
    </span>
  ) : null;

const ARROW = { up: "arrowUp", down: "arrowDown", left: "arrowLeft", right: "arrowRight" } as const;

export function Pin({ number, on, away, lost, className, ...rest }: { number: number; on: boolean; /** Scrolled out of view, this way. */ away?: keyof typeof ARROW | undefined; /** What it points at isn't on screen. */ lost?: boolean | undefined } & Omit<ComponentProps<"button">, "children">) {
  return (
    <button type="button" {...rest} className={cx(styles.mark, styles.pin, on && styles.on, lost && styles.lost, className)}>
      {number}
      {away && <Icon name={ARROW[away]} size={11} strokeWidth={2.6} />}
    </button>
  );
}
