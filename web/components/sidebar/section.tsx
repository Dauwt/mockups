import type { ReactNode } from "react";
import styles from "./section.module.css";

/** A titled group in the part that scrolls. The title stays at the top while its rows pass under it. */
export function SidebarSection({ title, count, action, children }: { title: ReactNode; count?: number; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <div className={styles.title}>
        <h2>{title}</h2>
        {count !== undefined && <small>{count}</small>}
        {action && <span className={styles.action}>{action}</span>}
      </div>
      {children}
    </section>
  );
}
