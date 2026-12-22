"use client";
/** Short messages in the corner: something happened that the user didn't do on this page, or an action's result. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, ButtonLink, IconButton } from "./ui/button.tsx";
import { cx } from "./ui/cx.ts";
import { Icon, type IconName } from "./ui/icon.tsx";
import styles from "./toast.module.css";

export interface Toast {
  /** A toast with the same id replaces the one on screen. */
  id?: string;
  title: string;
  body?: string;
  /** `attention` waits for the user; `bad` is an error. */
  tone?: "plain" | "attention" | "ok" | "bad";
  /** A link when it has `href`. Using it closes the toast. */
  action?: { label: string; href: string } | { label: string; onSelect: () => void };
  /** Milliseconds on screen, not counting while the pointer or focus is on the stack. */
  duration?: number;
}
type Shown = Toast & { id: string; leaving: boolean; revision: number };

interface Toasts {
  /** Shows a toast and returns its id. */
  toast: (toast: Toast) => string;
  dismiss: (id: string) => void;
}
const Context = createContext<Toasts | null>(null);

export function useToast(): Toasts {
  const value = useContext(Context);
  if (!value) throw new Error("useToast needs <ToastProvider>");
  return value;
}

/** More than this and the oldest leaves. */
const MOST = 4;
const DURATION = 6000;
const ICON: Record<NonNullable<Toast["tone"]>, IconName | null> = { plain: null, attention: "layers", ok: "check", bad: "warning" };
let count = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Shown[]>([]);
  const dismiss = useCallback((id: string) => setToasts((all) => (all.some((t) => t.id === id && !t.leaving) ? all.map((t) => (t.id === id ? { ...t, leaving: true } : t)) : all)), []);
  const toast = useCallback((given: Toast) => {
    const revision = ++count;
    const shown: Shown = { ...given, id: given.id ?? `toast-${revision}`, leaving: false, revision };
    setToasts((all) => {
      if (all.some((t) => t.id === shown.id)) return all.map((t) => (t.id === shown.id ? shown : t));
      const staying = all.filter((t) => !t.leaving);
      const excess = staying.slice(0, Math.max(0, staying.length + 1 - MOST));
      return [...all.map((t) => (excess.includes(t) ? { ...t, leaving: true } : t)), shown];
    });
    return shown.id;
  }, []);
  const remove = useCallback((id: string) => setToasts((all) => all.filter((t) => t.id !== id || !t.leaving)), []);
  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);
  return (
    <Context value={value}>
      {children}
      <Stack toasts={toasts} dismiss={dismiss} remove={remove} />
    </Context>
  );
}

function Stack({ toasts, dismiss, remove }: { toasts: Shown[]; dismiss: (id: string) => void; remove: (id: string) => void }) {
  const stack = useRef<HTMLDivElement>(null);
  const heights = useRef(new Map<Element, number>());
  const [held, setHeld] = useState(false);
  const [hidden, setHidden] = useState(false);

  // Time stops in a background tab, so nothing passes unseen.
  useEffect(() => {
    const look = () => setHidden(document.hidden);
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);

  // The others slide to their new place when one arrives or leaves. The stack grows up from its bottom edge.
  useLayoutEffect(() => {
    const el = stack.current!;
    const before = heights.current;
    heights.current = new Map([...el.children].map((c) => [c, el.offsetHeight - (c as HTMLElement).offsetTop]));
    const { transitionDuration, transitionTimingFunction } = getComputedStyle(el);
    for (const [item, height] of heights.current) {
      const moved = height - (before.get(item) ?? height);
      if (moved) item.animate({ translate: [`0 ${moved}px`, "0 0"] }, { duration: parseFloat(transitionDuration) * 1000, easing: transitionTimingFunction });
    }
    if (!toasts.length) setHeld(false);
  }, [toasts]);

  return (
    <div ref={stack} className={cx(styles.stack, toasts.length > 0 && styles.filled)} role="region" aria-label="Notifications" aria-live="polite" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {toasts.map((t) => (
        <Item key={t.id} toast={t} held={held || hidden} dismiss={dismiss} remove={remove} />
      ))}
    </div>
  );
}

function Item({ toast: t, held, dismiss, remove }: { toast: Shown; held: boolean; dismiss: (id: string) => void; remove: (id: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const left = useRef(0);
  const { id, leaving, revision, duration = DURATION, tone = "plain" } = t;
  const close = () => dismiss(id);
  useEffect(() => void (left.current = duration), [revision, duration]);
  useEffect(() => {
    if (held || leaving) return;
    const since = performance.now();
    const timer = setTimeout(() => dismiss(id), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= performance.now() - since;
    };
  }, [held, leaving, revision, id, dismiss]);
  useEffect(() => {
    if (leaving) void Promise.allSettled(el.current!.getAnimations().map((a) => a.finished)).then(() => remove(id));
  }, [leaving, id, remove]);

  const icon = ICON[tone];
  return (
    <div ref={el} className={cx(styles.toast, styles[tone], leaving && styles.leaving)} role={tone === "bad" ? "alert" : undefined} inert={leaving}>
      {icon && <Icon name={icon} />}
      <div className={styles.text}>
        <b>{t.title}</b>
        {t.body && <span>{t.body}</span>}
      </div>
      {t.action &&
        ("href" in t.action ? (
          <ButtonLink href={t.action.href} onClick={close}>
            {t.action.label}
          </ButtonLink>
        ) : (
          <Button
            onClick={() => {
              close();
              if (t.action && "onSelect" in t.action) t.action.onSelect();
            }}
          >
            {t.action.label}
          </Button>
        ))}
      <IconButton icon="close" label="Dismiss" side="top" onClick={close} />
    </div>
  );
}
