"use client";
import { useEffect } from "react";

/**
 * Keeps the keyboard in the app. A mockup can focus itself at any time, also a small preview, and in Firefox that takes the
 * keys away from what the user is typing or from the shortcuts. Only a mockup the user clicked into may have them.
 */
export function useKeyboard() {
  useEffect(() => {
    let last: HTMLElement | null = null;
    const isMockup = (el: Element | null): el is HTMLIFrameElement => el instanceof HTMLIFrameElement;
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && !isMockup(e.target)) last = e.target;
    };
    // A click on nothing in particular takes the focus from everything.
    const onPress = () => (last = null);
    const giveBack = () => {
        const taken = document.activeElement;
        if (!isMockup(taken) || taken.closest("[data-canvas-frame][data-open]")) return;
        taken.blur();
        window.focus();
        const mine = document.querySelector<HTMLElement>("[data-canvas-frame][data-open] iframe") ?? last;
        if (mine?.isConnected) mine.focus({ preventScroll: true });
    };
    const onBlur = () => setTimeout(giveBack);
    // From one mockup to another, this window gets no event at all.
    const timer = setInterval(() => isMockup(document.activeElement) && giveBack(), 300);
    window.addEventListener("focusin", onFocus);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("blur", onBlur);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}
