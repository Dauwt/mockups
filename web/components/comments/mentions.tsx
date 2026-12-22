"use client";
/** Offers the comments while a "#" is being written in a text field, and puts the chosen one's number there. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { commentName, isEmpty } from "@core/comment.ts";
import { cx } from "../ui/cx.ts";
import { follow, place } from "../ui/place.ts";
import { useComments } from "./comments.tsx";
import styles from "./mentions.module.css";
import { NumberMark } from "./pin.tsx";

/** The "#…" that ends at the caret. */
const BEFORE = /(?:^|[^\w&#/])#([^\s#]{0,30})$/;

export function useMentions({ field, onChange, self }: { field: RefObject<HTMLTextAreaElement | null>; onChange: (value: string) => void; /** The comment being written, which can't mean itself. */ self?: number | undefined }) {
  const comments = useComments();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const words = asked?.toLowerCase() ?? "";
  const options = asked === null || !comments ? [] : comments.list.filter((c) => c.number !== self && !isEmpty(c) && (String(c.number).startsWith(words) || (words !== "" && `${commentName(c)} ${c.text ?? ""}`.toLowerCase().includes(words))));
  const open = options.length > 0;
  const chosen = Math.min(at, options.length - 1);
  const light = comments?.light;
  const lit = open ? options[chosen]!.number : null;

  // The pin of the one about to be mentioned lights up, so its number can be checked.
  useEffect(() => {
    if (lit === null) return;
    light?.(lit);
    return () => light?.(null);
  }, [lit, light]);
  useLayoutEffect(() => {
    const [el, anchor] = [panel.current, field.current];
    if (!el || !anchor) return;
    if (!open) return void (el.matches(":popover-open") && el.hidePopover());
    if (!el.matches(":popover-open")) el.showPopover();
    const move = () => place(el, anchor, "bottom", "start", 4);
    move();
    return follow(el, move);
  }, [open, field, options.length]);

  const read = () => {
    const el = field.current;
    const typed = el && el.selectionStart === el.selectionEnd ? (BEFORE.exec(el.value.slice(0, el.selectionStart))?.[1] ?? null) : null;
    if (typed !== asked) setAt(0);
    setAsked(typed);
  };
  const insert = (number: number) => {
    const el = field.current!;
    const caret = el.selectionStart;
    const from = caret - (asked?.length ?? 0) - 1;
    const after = el.value.slice(caret);
    const text = `#${number}${/^\s|^[.,;:!?)]/.test(after) ? "" : " "}`;
    onChange(el.value.slice(0, from) + text + after);
    setAsked(null);
    requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      el.setSelectionRange(from + text.length, from + text.length);
    });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!open || e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
    const actions: Record<string, () => void> = {
      ArrowDown: () => setAt((chosen + 1) % options.length),
      ArrowUp: () => setAt((chosen + options.length - 1) % options.length),
      Enter: () => insert(options[chosen]!.number),
      Tab: () => insert(options[chosen]!.number),
      Escape: () => setAsked(null),
    };
    const action = actions[e.key];
    if (!action) return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };
  return {
    /** For the text field. */
    props: comments ? { onKeyDown, onSelect: read, onBlur: () => setAsked(null), "aria-controls": open ? id : undefined, "aria-activedescendant": open ? `${id}-${options[chosen]!.number}` : undefined } : {},
    read,
    list: comments && (
      <div ref={panel} id={id} popover="manual" role="listbox" aria-label="Comments" className={styles.panel}>
        {options.map((c, i) => (
          <button
            key={c.id}
            id={`${id}-${c.number}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={i === chosen}
            className={cx(styles.option, i === chosen && styles.on)}
            onPointerMove={() => i !== chosen && setAt(i)}
            onPointerDown={(e) => e.preventDefault()} // The field keeps the focus.
            onClick={() => insert(c.number)}
          >
            <NumberMark number={c.number} on={i === chosen} />
            <span>
              <b>{c.text?.trim() || "Only images"}</b>
              <small>{commentName(c)}</small>
            </span>
          </button>
        ))}
      </div>
    ),
  };
}
