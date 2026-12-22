"use client";
/** Popover: any content beside a button. Menu items: rows for it. Both close on Escape, an outside click or a choice. */
import { createContext, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { NavLink } from "../nav-link.tsx";
import { Icon, type IconName } from "./icon.tsx";
import { cx } from "./cx.ts";
import styles from "./menu.module.css";
import { follow, inView, measured, place, type Align, type Side } from "./place.ts";

const Close = createContext<() => void>(() => {});
export const useClosePopover = () => useContext(Close);

export interface TriggerProps {
  ref: Ref<HTMLButtonElement>;
  popoverTarget: string;
  "aria-expanded": boolean;
  "aria-haspopup": "menu" | "dialog";
  onKeyDown?: (e: KeyboardEvent) => void;
}

/** `trigger` gets props to spread on a `Button` or `IconButton`. */
export function Popover({ trigger, children, label, side = "bottom", align = "start", menu = false, className }: { trigger: (props: TriggerProps) => ReactElement; children: ReactNode; label: string; side?: Side; align?: Align; menu?: boolean; className?: string }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  // The contents render only while the panel shows, so closed menus cost nothing. They stay until it has faded out.
  const [filled, setFilled] = useState(false);
  const rows = () => [...(panel.current?.querySelectorAll<HTMLElement>("[role^=menuitem]:not(:disabled)") ?? [])];

  useEffect(() => {
    const [el, anchor] = [panel.current, button.current];
    if (!open || !el || !anchor) return;
    return follow(el, () => (inView(anchor) ? place(el, anchor, side, align) : el.hidePopover()));
  }, [open, side, align]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.stopPropagation(); // The page's shortcuts don't act on an open menu.
    if (!menu) return;
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Tab") return panel.current?.hidePopover();
    if (e.key === "ArrowDown") all[(at + 1) % all.length]?.focus();
    else if (e.key === "ArrowUp") all.at(at < 0 ? -1 : at - 1)?.focus();
    else if (e.key === "Home") all[0]?.focus();
    else if (e.key === "End") all.at(-1)?.focus();
    else if (e.key.length === 1 && e.key !== " ") {
      const again = e.timeStamp - typed.current.at < 600;
      const text = (again ? typed.current.text : "") + e.key.toLowerCase();
      typed.current = { text, at: e.timeStamp };
      // The first letter moves on to the next match; more letters narrow it down.
      const from = text.length > 1 ? Math.max(0, at) : at + 1;
      [...all.slice(from), ...all.slice(0, from)].find((r) => r.textContent?.trim().toLowerCase().startsWith(text))?.focus();
    } else return;
    e.preventDefault();
  };

  return (
    <>
      {trigger({
        ref: button,
        popoverTarget: id,
        "aria-expanded": open,
        "aria-haspopup": menu ? "menu" : "dialog",
        ...(menu && {
          onKeyDown: (e) => {
            if (open || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
            e.preventDefault();
            e.stopPropagation();
            panel.current?.showPopover({ source: button.current! });
          },
        }),
      })}
      <div
        ref={panel}
        id={id}
        popover="auto"
        role={menu ? "menu" : "dialog"}
        aria-label={label}
        tabIndex={-1}
        className={cx(styles.panel, className)}
        onBeforeToggle={(e) => {
          const el = panel.current;
          if (e.target !== el || !el || !button.current) return;
          const now = e.newState === "open";
          if (!now) return setOpen(false);
          // Filled and placed before it shows, so its first frame is already right.
          flushSync(() => {
            setOpen(true);
            setFilled(true);
          });
          measured(el, () => place(el, button.current!, side, align));
        }}
        onToggle={(e) => {
          const el = panel.current;
          if (e.target !== el || !el) return;
          if (e.newState === "closed") {
            void Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(() => el.matches(":popover-open") || setFilled(false));
          } else if (menu && !el.contains(document.activeElement)) {
            const all = rows();
            const checked = all.find((r) => r.getAttribute("aria-checked") === "true");
            if (checked) el.scrollTop = checked.offsetTop - (el.clientHeight - checked.offsetHeight) / 2;
            // Opened with the mouse, no row is lit until the pointer reaches one.
            (checked ?? (button.current?.matches(":focus-visible") ? all[0] : el))?.focus({ preventScroll: true });
          }
        }}
        onKeyDown={onKeyDown}
      >
        <Close value={() => panel.current?.hidePopover()}>{filled && children}</Close>
      </div>
    </>
  );
}

export const Menu = (props: Omit<Parameters<typeof Popover>[0], "menu">) => <Popover {...props} menu />;

interface ItemProps {
  icon?: IconName;
  hint?: ReactNode;
  /** Makes it one of a group of choices. */
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  /** Makes it a link. */
  href?: string;
  children: ReactNode;
}

export function MenuItem({ icon, hint, checked, danger, disabled, onSelect, href, children }: ItemProps) {
  const close = useClosePopover();
  const row = {
    tabIndex: -1,
    role: checked === undefined ? "menuitem" : "menuitemradio",
    "aria-checked": checked,
    className: cx(styles.item, danger && styles.danger),
    // The pointer and the arrow keys move the same highlight.
    onPointerMove: (e: PointerEvent<HTMLElement>) => e.pointerType === "mouse" && document.activeElement !== e.currentTarget && e.currentTarget.focus({ preventScroll: true }),
    onPointerLeave: (e: PointerEvent<HTMLElement>) => e.pointerType === "mouse" && e.currentTarget.closest<HTMLElement>("[popover]")?.focus({ preventScroll: true }),
    onClick: () => {
      close();
      onSelect?.();
    },
  };
  const content = (
    <>
      {icon && <Icon name={icon} size={15} />}
      <span className={styles.text}>{children}</span>
      {hint && <span className={styles.hint}>{hint}</span>}
      {checked && <Icon name="check" size={14} className={styles.check} />}
    </>
  );
  if (href)
    return (
      <NavLink {...row} href={href}>
        {content}
      </NavLink>
    );
  return (
    <button type="button" {...row} disabled={disabled}>
      {content}
    </button>
  );
}
export const MenuLabel = ({ children }: { children: ReactNode }) => <div className={styles.label}>{children}</div>;
export const MenuLine = () => <div className={styles.line} role="separator" />;
