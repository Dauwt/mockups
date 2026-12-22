"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Presentation, Question } from "@core/schema.ts";
import { rebase, stateOf, type Draft, type DraftState } from "./draft.ts";

export type { Draft, Verdict } from "./draft.ts";
export type ChangeDraft = (change: (d: Draft) => Draft) => void;

/** Reads a stored draft. Before images, only the draft itself was stored. */
function parse(text: string | null, presentation: Presentation | null): DraftState | null {
  try {
    const value = JSON.parse(text ?? "null") as DraftState | Draft | null;
    if (!value) return null;
    return "draft" in value ? value : { ...stateOf(presentation), draft: value };
  } catch {
    return null; // Unreadable: start from what was sent.
  }
}

/**
 * Unsent feedback, kept in the browser per version so a reload loses nothing. Tabs with the same version share one
 * draft, and feedback sent from elsewhere is combined with it.
 */
export function useDraft(id: string, presentation: Presentation | null, questions: readonly Question[]) {
  const key = `mockups:draft:${id}`;
  // By version, so what finishes late, such as an upload, lands in the draft it was meant for.
  const states = useRef(new Map<string, DraftState>());
  const [, render] = useState(0);
  const now = useRef({ presentation, questions });
  now.current = { presentation, questions };

  const show = useCallback((k: string, state: DraftState) => {
    states.current.set(k, state);
    render((n) => n + 1);
  }, []);
  const save = useCallback(
    (state: DraftState | null) => {
      if (state) show(key, state);
      try {
        if (state) localStorage.setItem(key, JSON.stringify(state));
        else localStorage.removeItem(key);
      } catch {
        // Still kept in memory.
      }
    },
    [key, show],
  );

  const revision = presentation?.revision ?? 0;
  useEffect(() => {
    const { presentation: sent, questions: asked } = now.current;
    let state = states.current.get(key) ?? null;
    try {
      state ??= parse(localStorage.getItem(key), sent);
    } catch {
      // No storage in this browser.
    }
    if (!sent || !state) return show(key, stateOf(sent));
    if (state.revision >= revision) return show(key, state);
    const next = rebase(state, sent, asked);
    show(key, next);
    save(next.merged ? next : null);
  }, [key, revision, show, save]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      // A removed draft was sent, and that arrives as a new revision.
      const state = e.key === key && e.newValue ? parse(e.newValue, now.current.presentation) : null;
      if (state) show(key, state);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key, show]);

  const state = states.current.get(key) ?? stateOf(presentation);
  const change = useCallback<ChangeDraft>(
    (fn) => {
      const before = states.current.get(key) ?? stateOf(now.current.presentation);
      save({ ...before, draft: fn(before.draft) });
    },
    [key, save],
  );
  /** After sending `draft`: only what was written since then is still unsent. */
  const sent = useCallback(
    (draft: Draft, result: Presentation) => {
      const before = states.current.get(key) ?? stateOf(result);
      const { merged, ...next } = rebase({ draft: before.draft, base: draft, revision: before.revision }, result, now.current.questions);
      show(key, next);
      save(merged ? next : null);
    },
    [key, show, save],
  );
  return { ...state, change, sent };
}
