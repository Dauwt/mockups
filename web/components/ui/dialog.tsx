"use client";
/** Questions the app asks before acting. `useDialogs()` replaces the browser's confirm() and prompt(). */
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "./button.tsx";
import styles from "./dialog.module.css";

interface Ask {
  title: string;
  body?: string;
  /** The button that goes ahead, named after what it does. */
  action: string;
  danger?: boolean;
  /** Asks for text, starting from this value. */
  value?: string;
}
type Asking = Ask & { answer: (value: string | null) => void };

interface Dialogs {
  confirm: (ask: Omit<Ask, "value">) => Promise<boolean>;
  prompt: (ask: Ask & { value: string }) => Promise<string | null>;
}
const Context = createContext<Dialogs | null>(null);

export function useDialogs(): Dialogs {
  const value = useContext(Context);
  if (!value) throw new Error("useDialogs needs <DialogProvider>");
  return value;
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<Asking | null>(null);
  const [text, setText] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const backdrop = useRef(false);
  const ask = useCallback(
    (a: Ask) =>
      new Promise<string | null>((answer) => {
        setText(a.value ?? "");
        setAsking((before) => {
          before?.answer(null); // A newer question replaces one that is still open.
          return { ...a, answer };
        });
      }),
    [],
  );
  const dialogs = useMemo<Dialogs>(() => ({ confirm: async (a) => (await ask(a)) !== null, prompt: async (a) => (await ask(a))?.trim() || null }), [ask]);
  useLayoutEffect(() => {
    if (!asking || !ref.current) return;
    if (!ref.current.open) ref.current.showModal();
    ref.current.querySelector<HTMLElement>("[data-first]")?.focus();
  }, [asking]);

  // The question stays rendered while the dialog fades out.
  const finish = (value: string | null) => {
    asking?.answer(value);
    ref.current?.close();
  };
  return (
    <Context value={dialogs}>
      {children}
      <dialog
        ref={ref}
        className={styles.dialog}
        aria-label={asking?.title}
        onKeyDown={(e) => e.stopPropagation()}
        onClose={() => ref.current?.open || asking?.answer(null)} // The event comes late, when the next question may be open already.
        // Only a press that starts and ends outside closes it, not a text selection dragged out of the field.
        onPointerDown={(e) => (backdrop.current = e.target === ref.current)}
        onClick={(e) => backdrop.current && e.target === ref.current && finish(null)}
      >
        {asking && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              finish(text);
            }}
          >
            <h2>{asking.title}</h2>
            {asking.body && <p>{asking.body}</p>}
            {asking.value !== undefined && <input className={styles.input} data-first required value={text} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} aria-label={asking.title} />}
            <div className={styles.actions}>
              <Button variant="ghost" data-first={(asking.danger && asking.value === undefined) || undefined} onClick={() => finish(null)}>
                Cancel
              </Button>
              <Button type="submit" variant={asking.danger ? "danger" : "primary"} data-first={(!asking.danger && asking.value === undefined) || undefined}>
                {asking.action}
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </Context>
  );
}
