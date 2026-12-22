"use client";
/** The sidebar's frame, the same in the library and in a set: header, fixed rows, the part that scrolls, footer. */
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { paths } from "@core/urls.ts";
import { useConfig } from "@/lib/client.tsx";
import { useSetting, useUpdateSettings } from "@/lib/settings.tsx";
import { openPalette } from "../command-palette.tsx";
import { Logo } from "../logo.tsx";
import { NavLink } from "../nav-link.tsx";
import { Qr } from "../qr.tsx";
import { IconButton } from "../ui/button.tsx";
import type { IconName } from "../ui/icon.tsx";
import { Kbd } from "../ui/kbd.tsx";
import { Popover, useClosePopover } from "../ui/menu.tsx";
import { ShellContext, SIDEBAR_ID, useShell } from "./app-shell.tsx";
import { Inbox } from "./inbox.tsx";
import { SidebarButton } from "./item.tsx";
import styles from "./sidebar.module.css";

export function Sidebar({ label, children }: { label: string; children: ReactNode }) {
  const { closeDrawer } = useShell();
  return (
    <aside id={SIDEBAR_ID} className={styles.sidebar} aria-label={label} onClick={(e) => (e.target as HTMLElement).closest("a") && closeDrawer()}>
      <Header />
      {children}
      <Footer />
    </aside>
  );
}

function Header() {
  const { collapsed, toggle, closeDrawer } = useShell();
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac/.test(navigator.platform)), []);
  return (
    <>
      <div className={styles.header}>
        <NavLink className={styles.logo} href={paths.home} aria-label="mockups, home">
          <Logo />
        </NavLink>
        <span className={styles.toggle}>
          <IconButton icon="panelLeft" label={collapsed ? "Expand sidebar" : "Collapse sidebar"} shortcut="[" side={collapsed ? "right" : "bottom"} aria-controls={SIDEBAR_ID} onClick={toggle} />
        </span>
        <span className={styles.close}>
          <IconButton icon="close" label="Close the menu" data-drawer-close onClick={closeDrawer} />
        </span>
      </div>
      <SidebarGroup>
        <SidebarButton
          look="field"
          icon="search"
          label="Search"
          shortcut={mac ? "⌘K" : "Ctrl K"}
          end={<Kbd>{mac ? "⌘K" : "Ctrl K"}</Kbd>}
          onClick={() => {
            closeDrawer();
            openPalette();
          }}
        />
      </SidebarGroup>
    </>
  );
}

/** Rows that stay in place. */
export const SidebarGroup = ({ children }: { children: ReactNode }) => <div className={styles.group} data-glide>{children}</div>;

/**
 * Keeps the list where it is between pages: the clicked row stays under the pointer while rounds fold and unfold
 * around it. The row of the page on screen is brought into view only when it isn't.
 */
function useSteadyList(ref: RefObject<HTMLDivElement | null>) {
  const path = usePathname();
  const clicked = useRef<{ row: Element; y: number } | null>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const was = clicked.current;
    if (was?.row.isConnected) box.scrollTop += was.row.getBoundingClientRect().top - was.y;
    clicked.current = null;
    const row = [...box.querySelectorAll("[aria-current]")].at(-1);
    if (row) {
      const area = box.getBoundingClientRect();
      const { top, bottom, height } = row.getBoundingClientRect();
      const above = top - (area.top + 36); // Section titles stick to the top.
      const below = bottom - (area.bottom - 8);
      if (above < 0 || below > 0) box.scrollTop += first.current ? top - area.top - (area.height - height) / 2 : above < 0 ? above : below;
    }
    first.current = false;
  }, [path, ref]);
  return (e: MouseEvent) => {
    const row = (e.target as HTMLElement).closest("a");
    if (row) clicked.current = { row, y: row.getBoundingClientRect().top };
  };
}

/** The part that scrolls. In the rail it becomes one button that opens the same list beside it. */
export function SidebarList({ label, icon, current, waiting, children }: { label: string; icon: IconName; /** The row that is open, when it's in this list. */ current?: string | undefined; waiting: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const onClick = useSteadyList(box);
  return (
    <div className={styles.middle} data-glide>
      <div className={styles.scroll} ref={box} onClick={onClick}>
        <nav className={styles.list} aria-label={label}>
          {children}
        </nav>
      </div>
      <div className={styles.rail}>
        <Popover
          label={label}
          side="right"
          trigger={(props) => <SidebarButton {...props} icon={icon} label={label} tip={current ? `${label} · ${current}` : label} current={Boolean(current)} waiting={waiting} />}
        >
          <Flyout>{children}</Flyout>
        </Popover>
      </div>
    </div>
  );
}

function Flyout({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useClosePopover();
  const shell = useShell();
  useSteadyList(box);
  return (
    <div className={styles.flyout} ref={box} onClick={(e) => (e.target as HTMLElement).closest("a") && close()}>
      <ShellContext value={{ ...shell, collapsed: false }}>
        <div className={styles.list}>{children}</div>
      </ShellContext>
    </div>
  );
}

function Footer() {
  const { version, lan, token } = useConfig();
  const set = useUpdateSettings();
  const dark = useSetting("ui") === "dark";
  return (
    <div className={styles.footer}>
      <Inbox />
      <div className={styles.tools}>
        <IconButton icon={dark ? "sun" : "moon"} label={dark ? "Light theme" : "Dark theme"} side="right" onClick={() => set({ ui: dark ? "light" : "dark" })} />
        {lan && token && <Qr label="Open on a device" url={`${lan}/#token=${token}`} here trigger={(props) => <IconButton {...props} icon="qr" label="Open on a device" side="right" />} />}
        <span className={styles.version}>v{version}</span>
      </div>
    </div>
  );
}
