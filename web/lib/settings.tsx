"use client";
/**
 * Viewer preferences. Kept in a cookie so the server renders the page right the first time. Every tab shares the cookie,
 * so a change goes into what it holds now, and the other tabs hear of it. A component only renders for the ones it reads.
 */
import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cookieOf, readSettings, SETTINGS_COOKIE, type Settings } from "./settings-shared.ts";

type Update = (patch: Partial<Settings>) => void;

/** Shows the other theme as one cross-fade of the whole window. */
function switchTheme(ui: Settings["ui"], render: () => void) {
  const root = document.documentElement;
  const apply = () => {
    root.dataset.ui = ui;
    flushSync(render);
  };
  root.dataset.switchingTheme = "";
  const done = () => delete root.dataset.switchingTheme;
  if (!document.startViewTransition || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    apply();
    requestAnimationFrame(done);
    return;
  }
  const transition = document.startViewTransition({ update: apply, types: ["theme"] });
  transition.ready.catch(() => {}); // Skipped: the new theme shows without the fade.
  void transition.finished.finally(() => document.activeViewTransition?.types.has("theme") || done());
}

class Store {
  /** What is on screen, which is what the server rendered until something changes. */
  #shown: Settings;
  /** The newest, ahead of `#shown` while a fade starts. */
  #latest: Settings;
  readonly #listeners = new Set<() => void>();
  #tabs: BroadcastChannel | null = null;

  constructor(initial: Settings) {
    this.#shown = this.#latest = initial;
  }
  readonly get = () => this.#shown;
  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };
  readonly update: Update = (patch) => {
    const kept = cookieOf(document.cookie);
    const next = { ...(kept === undefined ? this.#latest : readSettings(kept)), ...patch };
    document.cookie = `${SETTINGS_COOKIE}=${encodeURIComponent(JSON.stringify(next))}; path=/; max-age=31536000; samesite=strict`;
    this.#tabs?.postMessage(next);
    this.#show(next);
  };
  /** Takes over what the cookie has, for changes this tab didn't hear of. */
  readonly sync = () => {
    const kept = cookieOf(document.cookie);
    if (kept !== undefined) this.#show(readSettings(kept));
  };
  #show(next: Settings) {
    const before = this.#latest;
    this.#latest = next;
    const render = () => {
      this.#shown = this.#latest; // A later change may arrive before the fade starts.
      for (const listener of this.#listeners) listener();
    };
    if (next.ui === before.ui) render();
    else switchTheme(next.ui, render);
  }
  connect() {
    this.#tabs = new BroadcastChannel("mockups:settings");
    // With the settings, because Firefox shows another tab's cookie only a moment later.
    this.#tabs.onmessage = (e: MessageEvent<Settings>) => this.#show(e.data);
    return () => {
      this.#tabs?.close();
      this.#tabs = null;
    };
  }
}

const Context = createContext<Store | null>(null);

export function SettingsProvider({ initial, children }: { initial: Settings; children: ReactNode }) {
  const [store] = useState(() => new Store(initial));
  useLayoutEffect(() => store.connect(), [store]);
  const rendered = JSON.stringify(initial);
  useLayoutEffect(() => {
    store.sync();
    // A refresh asked for before a change may bring the theme of before it.
    document.documentElement.dataset.ui = store.get().ui;
  }, [store, rendered]);
  return <Context value={store}>{children}</Context>;
}

function useStore(): Store {
  const store = useContext(Context);
  if (!store) throw new Error("Settings need <SettingsProvider>");
  return store;
}

/** One preference. The component renders again only when this one changes. */
export function useSetting<K extends keyof Settings>(key: K): Settings[K] {
  const store = useStore();
  const get = () => store.get()[key];
  return useSyncExternalStore(store.subscribe, get, get);
}

/** Changes preferences. Always the same function. */
export const useUpdateSettings = (): Update => useStore().update;

/** The preferences at the moment of asking, for handlers. */
export const useSettingsNow = (): (() => Settings) => useStore().get;
