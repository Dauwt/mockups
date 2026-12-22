import type { ReactNode } from "react";
import { cx } from "../ui/cx.ts";
import { Icon, type IconName } from "../ui/icon.tsx";
import styles from "./notice.module.css";

/** One line the reader should know before the rest of the page. */
export const Notice = ({ tone = "info", icon = tone === "bad" ? "warning" : "archive", children }: { tone?: "info" | "bad"; icon?: IconName; children: ReactNode }) => (
  <div className={cx(styles.notice, styles[tone])} data-glide>
    <Icon name={icon} size={15} />
    <span>{children}</span>
  </div>
);
