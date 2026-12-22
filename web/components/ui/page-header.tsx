/** The pieces every ordinary page is built from: its title, its sections and what it says when empty. */
import type { ReactNode } from "react";
import { Icon, type IconName } from "./icon.tsx";
import styles from "./page-header.module.css";

export function PageHeader({ title, children, actions }: { title: ReactNode; /** One or two lines under the title. */ children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className={styles.header}>
      <div className={styles.text} data-glide>
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {actions && <div className={styles.actions} data-glide>{actions}</div>}
    </header>
  );
}

export const SectionTitle = ({ children, count }: { children: ReactNode; count?: number }) => (
  <h2 className={styles.section} data-glide>
    {children}
    {count !== undefined && <small>{count}</small>}
  </h2>
);

export function EmptyState({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={styles.empty} data-glide>
      <Icon name={icon} size={22} />
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
