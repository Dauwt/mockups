"use client";
import { startTransition, useCallback, useOptimistic } from "react";

/** After the next frame is on screen. Not much later in a hidden tab, which has no frames. */
export const painted = () =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 60);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      setTimeout(resolve);
    });
  });

/**
 * For a change that takes the browser a while, such as other mockups: `ahead` is what will be there, for the controls to
 * show at once, and `null` when it is there. `change` runs once the controls are on screen.
 */
export function useAhead<T>() {
  const [ahead, show] = useOptimistic<T | null>(null);
  const go = useCallback(
    (to: T, change: () => void) =>
      startTransition(async () => {
        show(to);
        await painted();
        change();
      }),
    [show],
  );
  return [ahead, go] as const;
}
