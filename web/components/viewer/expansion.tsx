"use client";
/** The canvas over the whole window. Goes in its overlay: moves to the device at hand, and offers the way back. */
import { useEffect, useLayoutEffect, useRef } from "react";
import { useCanvas } from "../canvas/canvas.tsx";
import { Button } from "../ui/button.tsx";
import styles from "./stage.module.css";

export function Expansion({ expanded, onExit }: { expanded: boolean; onExit: () => void }) {
  const { active, focus, fit } = useCanvas();
  const was = useRef(expanded);
  useLayoutEffect(() => {
    if (was.current === expanded) return;
    was.current = expanded;
    if (active) focus(active);
    else fit();
  }, [expanded, active, focus, fit]);
  useEffect(() => {
    if (!expanded || active) return; // The first Escape leaves the mockup.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || (e.target as Element).closest?.("[popover], dialog")) return;
      onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, active, onExit]);
  if (!expanded) return null;
  return (
    <div className={styles.exit} data-glide>
      <Button icon="collapse" onClick={onExit}>
        Back to the review
      </Button>
    </div>
  );
}
