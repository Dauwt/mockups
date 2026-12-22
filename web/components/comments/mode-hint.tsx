"use client";
/** Says that clicks place comments now, and how to stop. Goes in the canvas's overlay. */
import { IconButton } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { useComments } from "./comments.tsx";
import styles from "./mode-hint.module.css";

export function ModeHint() {
  const comments = useComments();
  if (!comments?.marking) return null;
  return (
    <div className={styles.place}>
      <div className={styles.hint} role="status">
        <Icon name="comment" size={14} />
        <span>
          <b>Commenting.</b> Click something, or drag over an area
        </span>
        <IconButton icon="close" label="Stop commenting" shortcut="Esc" onClick={() => comments.setMarking(false)} />
      </div>
    </div>
  );
}
