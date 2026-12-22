"use client";
/** The frame of every screen: the sidebar, then the page and its sheet. On a phone the sidebar is a drawer. */
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSetting, useUpdateSettings } from "@/lib/settings.tsx";
import { useKeyboard } from "@/lib/use-keyboard.ts";
import { openPalette } from "../command-palette.tsx";
import { IconButton } from "../ui/button.tsx";
import type { Panel } from "../ui/slide.ts";
import { Slide } from "../ui/slide-panel.tsx";
import styles from "./app-shell.module.css";

/** Matches the breakpoint in the stylesheets of this folder. */
const PHONE = "(max-width: 860px)";
export const SIDEBAR_ID = "sidebar";

interface Shell {
  /** Only the icons show. Never true in the phone's drawer. */
  collapsed: boolean;
  toggle: () => void;
  closeDrawer: () => void;
}
export const ShellContext = createContext<Shell | null>(null);
export function useShell(): Shell {
  const value = useContext(ShellContext);
  if (!value) throw new Error("useShell needs <AppShell>");
  return value;
}

/** Slides like a door: the outer box moves and the sidebar inside moves back, so only its right part is covered. */
function sidebarPanel(mover: HTMLElement): Panel {
  const shell = mover.closest<HTMLElement>("[data-sidebar]")!;
  const size = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
  const [closed, open] = [size("--sidebar-rail"), size("--sidebar")];
  return {
    closed,
    open,
    isOpen: () => shell.dataset.sidebar === "open",
    width: () => mover.getBoundingClientRect().right - shell.getBoundingClientRect().left,
    hold: (on) => {
      if (on) shell.dataset.sliding = shell.querySelector("main.main") ? "page" : "canvas";
      else delete shell.dataset.sliding;
    },
    move: (from, to, timing) => {
      const all = [
        mover.animate({ translate: [`${from - open}px`, `${to - open}px`] }, timing),
        mover.firstElementChild!.firstElementChild!.animate({ translate: [`${open - from}px`, `${open - to}px`] }, timing),
      ];
      // A row's background ends before the edge does.
      for (const row of mover.querySelectorAll<HTMLElement>("[data-lit]")) {
        if (row.offsetWidth) all.push(row.animate({ clipPath: [from, to].map((w) => `inset(0 ${open - w}px 0 0 round var(--r-md))`) }, timing));
      }
      return all;
    },
  };
}

export function AppShell({ sidebar, title, children }: { sidebar: ReactNode; /** Names the place in the phone's top bar. */ title: ReactNode; children: ReactNode }) {
  const set = useUpdateSettings();
  useKeyboard();
  const [drawer, setDrawer] = useState(false);
  const menu = useRef<HTMLSpanElement>(null);
  const aside = useRef<HTMLDivElement>(null);
  const mover = useRef<HTMLDivElement>(null);
  const open = useSetting("sidebarOpen");
  const toggle = useCallback(() => {
    if (matchMedia(PHONE).matches) setDrawer((d) => !d);
    else set({ sidebarOpen: !open });
  }, [open, set]);
  const closeDrawer = useCallback(() => setDrawer(false), []);

  const path = usePathname();
  useEffect(closeDrawer, [path, closeDrawer]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // On many keyboards "[" is typed with AltGr, which Windows reports as Ctrl + Alt.
      if (e.key !== "[" || e.repeat || e.metaKey || (e.ctrlKey && !e.getModifierState("AltGraph"))) return;
      if ((e.target as HTMLElement).closest?.("input, textarea, select, dialog, [contenteditable]") || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  useEffect(() => {
    if (!drawer) return;
    const button = menu.current?.querySelector("button");
    aside.current?.querySelector<HTMLElement>("[data-drawer-close]")?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    const phone = matchMedia(PHONE);
    window.addEventListener("keydown", onKey);
    phone.addEventListener("change", closeDrawer);
    return () => {
      window.removeEventListener("keydown", onKey);
      phone.removeEventListener("change", closeDrawer);
      // After this render, when the page can take focus again.
      requestAnimationFrame(() => button?.focus({ preventScroll: true }));
    };
  }, [drawer, closeDrawer]);

  const shell = useMemo<Shell>(() => ({ collapsed: !open && !drawer, toggle, closeDrawer }), [open, drawer, toggle, closeDrawer]);
  return (
    <ShellContext value={shell}>
      {/* Above, because below the page it would let the window scroll by a pixel. */}
      <span className="sr-only" role="status">
        {open ? "Sidebar expanded" : "Sidebar collapsed"}
      </span>
      <div className={styles.shell} data-sidebar={open ? "open" : "rail"} data-drawer={drawer || undefined}>
        <header className={styles.topbar} inert={drawer}>
          <span ref={menu}>
            <IconButton icon="panelLeft" label="Open the menu" onClick={() => setDrawer(true)} />
          </span>
          <span className={styles.title}>{title}</span>
          <IconButton icon="search" label="Search" onClick={openPalette} />
        </header>
        <div ref={aside} className={styles.aside}>
          <Slide open={open} easing="--ease" panel={() => sidebarPanel(mover.current!)}>
            <div ref={mover} className={styles.mover}>
              <div className={styles.clip}>{sidebar}</div>
              <div className={styles.edge} />
            </div>
          </Slide>
        </div>
        <div className={styles.scrim} onClick={closeDrawer} />
        <div className={styles.content} inert={drawer}>
          {children}
        </div>
      </div>
    </ShellContext>
  );
}
