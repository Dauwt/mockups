import type { ReactNode } from "react";
import styles from "./page.module.css";

/** The sheet every ordinary page is written on. Its contents adapt to its width with container queries. */
export const Page = ({ children }: { children: ReactNode }) => (
  <div className={styles.page}>
    <div className={styles.inner}>{children}</div>
  </div>
);
