"use client";
import type { ComponentProps } from "react";
import { NavLink } from "../nav-link.tsx";
import styles from "./button.module.css";
import { cx } from "./cx.ts";
import { Icon, type IconName } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";

interface Look {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "lg";
  icon?: IconName;
  wide?: boolean;
}
const look = ({ variant = "secondary", size = "md", wide }: Look, className?: string) => cx(styles.button, styles[variant], size === "lg" && styles.lg, wide && styles.wide, className);

export function Button({ variant, size, icon, wide, className, children, ...rest }: Look & ComponentProps<"button">) {
  return (
    <button type="button" {...rest} className={look({ variant, size, wide }, className)}>
      {icon && <Icon name={icon} size={15} />}
      {children}
    </button>
  );
}

/** A link that looks like a button. */
export function ButtonLink({ variant, size, icon, wide, className, children, ...rest }: Look & ComponentProps<typeof NavLink>) {
  return (
    <NavLink {...rest} className={look({ variant, size, wide }, className)}>
      {icon && <Icon name={icon} size={15} />}
      {children}
    </NavLink>
  );
}

/** A button that is only an icon. Its label shows as a tooltip, with the shortcut when there is one. */
export function IconButton({ icon, label, shortcut, side, className, ...rest }: { icon: IconName; label: string; shortcut?: string; side?: "top" | "right" | "bottom" | "left" } & Omit<ComponentProps<"button">, "children" | "aria-label" | "title">) {
  return (
    <Tooltip label={label} {...(shortcut ? { shortcut } : {})} {...(side ? { side } : {})}>
      <button type="button" {...rest} aria-label={label} className={cx(styles.button, styles.ghost, styles.icon, className)}>
        <Icon name={icon} />
      </button>
    </Tooltip>
  );
}
