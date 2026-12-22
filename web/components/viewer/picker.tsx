"use client";
/** A button that shows the current choice and opens the menu it came from. */
import type { ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { cx } from "../ui/cx.ts";
import { Icon } from "../ui/icon.tsx";
import { Menu } from "../ui/menu.tsx";
import type { Align, Side } from "../ui/place.ts";
import styles from "./picker.module.css";

interface Props {
  /** What is being chosen: "Round". */
  label: string;
  value: string;
  /** Said more quietly after the value. */
  detail?: ReactNode;
  side?: Side;
  align?: Align;
  /** Never shortens the value; for ones that are always short. */
  short?: boolean;
  className?: string;
  children: ReactNode;
}

export function Picker({ label, value, detail, side, align, short, className, children }: Props) {
  return (
    <Menu
      label={label}
      className={styles.menu}
      {...(side ? { side } : {})}
      {...(align ? { align } : {})}
      trigger={(props) => (
        <Button {...props} variant="ghost" className={cx(styles.picker, short && styles.short, className)} aria-label={`${label}: ${value}`}>
          <span className={styles.value}>{value}</span>
          {detail && <span className={styles.detail}>{detail}</span>}
          <Icon name="chevronsUpDown" size={13} />
        </Button>
      )}
    >
      {children}
    </Menu>
  );
}
