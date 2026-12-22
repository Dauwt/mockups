"use client";
/** The one bar above every canvas: where you are on the left, what you can do on the right. */
import type { ReactNode } from "react";
import type { SetRef } from "@core/library.ts";
import { paths } from "@core/urls.ts";
import { Icon } from "../ui/icon.tsx";
import { NavLink } from "../nav-link.tsx";
import styles from "./top-bar.module.css";

export function TopBar({ refs, setName, title, children, actions }: { refs: SetRef; setName: string; title: string; /** Pickers that continue the breadcrumb. */ children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className={styles.bar}>
      <div className={styles.where} data-glide>
        <NavLink className={styles.set} href={paths.set(refs)}>
          {setName}
        </NavLink>
        <Icon name="chevronRight" size={12} className={styles.divider} />
        <h1 title={title}>{title}</h1>
        {children && <Icon name="chevronRight" size={12} className={styles.level} />}
        {children}
      </div>
      <div className={styles.actions} data-glide>{actions}</div>
    </header>
  );
}

/** Text of a button that steps aside when the bar is narrow; screen readers still get it. */
export const WideOnly = ({ children }: { children: ReactNode }) => <span className={styles.wideOnly}>{children}</span>;
