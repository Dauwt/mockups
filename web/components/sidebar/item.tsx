"use client";
/**
 * The rows of the sidebar. Each has an icon in the same column and a fixed-width inside, so collapsing the sidebar
 * only clips the rows: nothing moves or wraps.
 */
import type { ComponentProps, ReactNode } from "react";
import { NavLink } from "../nav-link.tsx";
import { cx } from "../ui/cx.ts";
import { Icon, type IconName } from "../ui/icon.tsx";
import { Count, LiveDot } from "../ui/status.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import { useShell } from "./app-shell.tsx";
import styles from "./item.module.css";

interface Row {
  icon?: IconName;
  /** Takes the icon's place. */
  mark?: ReactNode;
  label: string;
  /** A second line. */
  detail?: string | undefined;
  /** At the end of the row. */
  end?: ReactNode;
  /** How many things wait for the user here. */
  waiting?: number;
  /** Always shown on hover. Without it, the label shows when it's cut or the sidebar is collapsed. */
  tip?: string | undefined;
  shortcut?: string;
  look?: "item" | "sub" | "field" | "context";
  /** For places that are rarely needed. */
  quiet?: boolean;
}

const cut = (row: Element) => [...row.querySelectorAll("[data-label]")].some((e) => e.scrollWidth > e.clientWidth);

function Tip({ label, tip, shortcut, children }: Pick<Row, "label" | "tip" | "shortcut"> & { children: ReactNode }) {
  const { collapsed } = useShell();
  return (
    <span className={styles.anchor}>
      <Tooltip label={tip ?? label} {...(shortcut ? { shortcut } : {})} side="right" when={(row) => collapsed || Boolean(tip) || cut(row)}>
        {children}
      </Tooltip>
    </span>
  );
}

function Inside({ icon, mark, label, detail, end, waiting = 0, look = "item" }: Row) {
  return (
    <span className={styles.row}>
      {look !== "sub" && <span className={cx(styles.slot, mark !== undefined && styles.mark)}>{mark ?? (icon && <Icon name={icon} />)}</span>}
      <span className={styles.text}>
        <span className={styles.label} data-label>
          {label}
        </span>
        {detail && <span className={styles.detail}>{detail}</span>}
      </span>
      {end}
      {waiting === 1 && <LiveDot still label="Waiting for your feedback" />}
      {waiting > 1 && <Count value={waiting} label="Waiting for your feedback" />}
      {waiting > 0 && <i className={styles.badge} />}
    </span>
  );
}

const split = <T extends Row>({ icon, mark, label, detail, end, waiting, tip, shortcut, look = "item", quiet, ...rest }: T) => ({
  row: { icon, mark, label, detail, end, waiting, look } as Row,
  tip: { label, tip, ...(shortcut ? { shortcut } : {}) },
  className: cx(styles.item, look !== "item" && styles[look], quiet && styles.quiet),
  rest,
});

/** `current`: "page" is the page on screen, "within" holds it. */
export function SidebarLink({ current, ...props }: Row & { current?: "page" | "within" | false } & Omit<ComponentProps<typeof NavLink>, "children" | "className">) {
  const { row, tip, className, rest } = split(props);
  return (
    <Tip {...tip}>
      <NavLink {...(rest as ComponentProps<typeof NavLink>)} className={className} data-lit={current ? "" : undefined} aria-current={current === "within" ? "true" : current || undefined}>
        <Inside {...row} />
      </NavLink>
    </Tip>
  );
}

export function SidebarButton({ current, ...props }: Row & { current?: boolean } & Omit<ComponentProps<"button">, "children" | "className">) {
  const { row, tip, className, rest } = split(props);
  return (
    <Tip {...tip}>
      <button type="button" {...rest} className={className} data-lit={current || props.look === "field" ? "" : undefined} aria-current={current || undefined}>
        <Inside {...row} />
      </button>
    </Tip>
  );
}

/** Rows that belong to the one above, joined by a guide line. */
export const SubItems = ({ children }: { children: ReactNode }) => <div className={styles.subitems}>{children}</div>;
/** A line of plain text between rows. */
export const SidebarHint = ({ children }: { children: ReactNode }) => <p className={styles.hint}>{children}</p>;
