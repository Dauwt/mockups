"use client";
import type { CSSProperties } from "react";
import { BACKDROPS } from "@/lib/settings-shared.ts";
import { useSetting } from "@/lib/settings.tsx";
import { cx } from "../ui/cx.ts";
import styles from "./backdrop.module.css";

/** The chosen backdrop as props for a `Canvas`. Whatever is drawn straight on it uses the `--on-canvas` colours. */
export function useBackdrop(): { className: string; style: CSSProperties } {
  const { color, light } = BACKDROPS[useSetting("backdrop")];
  return { className: cx(styles.backdrop, light === true && styles.light, light === false && styles.dark), style: (color ? { "--canvas": color } : {}) as CSSProperties };
}
