/** Turns pointers, wheels, pinches and keys on a canvas into moves of its camera. */
import type { Camera } from "./camera.ts";
import { velocity, type Point, type Sample } from "./view.ts";
import { isStep, pixels, zoomFactor } from "./wheel.ts";

/** Movement before a press becomes a drag. */
const SLOP = { mouse: 3, pen: 5, touch: 8 };

/** The canvas the user pointed at last. Keys go to it when there are several on screen. */
let current: Camera | null = null;

interface Frames {
  overlay: () => Element | null;
  /** The interactive frame's element. */
  active: () => Element | null;
  leave: () => void;
}

export function connect(camera: Camera, frames: Frames): () => void {
  const { root } = camera;
  const off = new AbortController();
  const { signal } = off;
  const inOverlay = (e: Event) => {
    const overlay = frames.overlay();
    return overlay !== null && e.composedPath().includes(overlay);
  };

  // Pointers ----------------------------------------------------------------------

  const pointers = new Map<number, Point>();
  let dragging = false;
  let samples: Sample[] = [];
  /** The press moved something, so its click means nothing. */
  let swallow = false;
  let hand = false;
  /** The press belongs to something in the canvas that draws or drags by itself. A second finger still pinches. */
  let owned = false;

  const begin = () => {
    dragging = true;
    swallow = true;
    for (const id of pointers.keys()) root.setPointerCapture(id);
    root.dataset.dragging = "";
  };
  const local = (e: PointerEvent) => camera.toLocal({ x: e.clientX, y: e.clientY });
  const middle = ([a, b]: Point[]) => ({ x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 });
  const spread = ([a, b]: Point[]) => Math.max(1, Math.hypot(a!.x - b!.x, a!.y - b!.y));

  root.addEventListener(
    "pointerdown",
    (e) => {
      if (inOverlay(e) || e.button > 1 || pointers.size === 2 || (pointers.size === 1 && e.pointerType !== "touch")) return;
      if (pointers.size === 0) {
        swallow = camera.catch();
        dragging = false;
        owned = (e.target as Element).closest("[data-canvas-own]") !== null;
      }
      camera.held = true;
      pointers.set(e.pointerId, local(e));
      samples = [];
      if (pointers.size === 2 || e.button === 1 || hand) begin();
    },
    { signal },
  );
  // On the window: a fast drag leaves the canvas before it has been recognized.
  window.addEventListener(
    "pointermove",
    (e) => {
      const from = pointers.get(e.pointerId);
      if (!from) return;
      if (e.pointerType === "mouse" && e.buttons === 0) return end(e);
      const to = local(e);
      if (!dragging) {
        if (owned) return;
        if (Math.hypot(to.x - from.x, to.y - from.y) < (SLOP[e.pointerType as "mouse"] ?? SLOP.mouse)) return;
        begin();
      }
      const before = [...pointers.values()];
      pointers.set(e.pointerId, to);
      if (pointers.size === 2) {
        const after = [...pointers.values()];
        camera.drag(middle(before), middle(after), spread(after) / spread(before));
        return;
      }
      camera.drag(from, to);
      samples = [...samples.slice(-30), { ...to, time: e.timeStamp }];
    },
    { signal },
  );
  const end = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size > 0) {
      samples = []; // One finger left of a pinch: it goes on as a drag.
      return;
    }
    delete root.dataset.dragging;
    camera.release(dragging && e.type === "pointerup" ? velocity(samples, e.timeStamp) : { x: 0, y: 0 });
    dragging = false;
  };
  window.addEventListener("pointerup", end, { signal });
  window.addEventListener("pointercancel", end, { signal });

  const afterDrag = (e: MouseEvent) => {
    if (!swallow || e.detail === 0 || inOverlay(e)) return; // A click from the keyboard has no detail.
    swallow = false;
    e.preventDefault();
    e.stopPropagation();
  };
  root.addEventListener("click", afterDrag, { signal, capture: true });
  root.addEventListener("auxclick", afterDrag, { signal, capture: true });
  root.addEventListener("dragstart", (e) => e.preventDefault(), { signal });
  // The middle button would start the browser's own scrolling.
  root.addEventListener("mousedown", (e) => e.button === 1 && !inOverlay(e) && e.preventDefault(), { signal });
  root.addEventListener(
    "dblclick",
    (e) => {
      if (!inOverlay(e) && !(e.target as Element).closest("[data-canvas-frame], a, button")) camera.fit();
    },
    { signal },
  );
  // Captured, so that a click on another frame first leaves this one and then activates that one.
  window.addEventListener(
    "click",
    (e) => {
      const active = frames.active();
      const path = e.composedPath();
      if (!active || path.includes(active) || inOverlay(e) || (swallow && path.includes(root))) return;
      frames.leave();
    },
    { signal, capture: true },
  );
  root.addEventListener("pointerenter", () => (current = camera), { signal });
  root.addEventListener("focusin", () => (current = camera), { signal });

  // Wheel and trackpad ------------------------------------------------------------

  let ctrlHeld = false;
  root.addEventListener(
    "wheel",
    (e) => {
      const zoom = e.ctrlKey || e.metaKey;
      if (!zoom && inOverlay(e)) return; // Menus and strips of controls scroll by themselves.
      e.preventDefault();
      if (zoom) return camera.zoomBy(zoomFactor(e, ctrlHeld || e.metaKey), camera.toLocal({ x: e.clientX, y: e.clientY }), isStep(e));
      const { x, y } = pixels(e);
      if (e.shiftKey && x === 0) camera.panBy(-y, 0, isStep(e));
      else camera.panBy(-x, -y, isStep(e));
    },
    { signal, passive: false },
  );

  // Safari reports a trackpad pinch as its own gesture events.
  let gesture = 1;
  const onGesture = (e: Event) => {
    e.preventDefault();
    const { scale, clientX, clientY } = e as Event & { scale: number; clientX: number; clientY: number };
    if (e.type === "gesturechange" && pointers.size === 0) camera.zoomBy(scale / gesture, camera.toLocal({ x: clientX, y: clientY }), false);
    gesture = e.type === "gesturechange" ? scale : 1;
  };
  for (const type of ["gesturestart", "gesturechange", "gestureend"]) root.addEventListener(type, onGesture, { signal });

  // Keys --------------------------------------------------------------------------

  const setHand = (on: boolean) => {
    hand = on;
    root.toggleAttribute("data-hand", on);
  };
  /** Digits go by their key, because Shift+0 types a different character on every keyboard. */
  const shortcut = (e: KeyboardEvent): (() => void) | undefined => {
    if (e.key === "0") return () => camera.fit();
    if (e.shiftKey && e.code === "Digit0") return () => camera.zoomTo(1);
    if (e.shiftKey && e.code === "Digit1" && e.key !== "1") return () => camera.fit();
    if (e.key === "+" || e.key === "=") return () => camera.zoomStep(1);
    if (e.key === "-") return () => camera.zoomStep(-1);
    return undefined;
  };
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Control") ctrlHeld = true;
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || target.isContentEditable || target.closest?.("input, textarea, select, dialog")) return;
      if (e.key === "Escape") {
        if (!frames.active()) return;
        e.preventDefault();
        return frames.leave();
      }
      if (current && current !== camera) return;
      if (e.key === " ") {
        // Space still presses a control reached with the keyboard. On a frame, Enter does that.
        if (target.matches("a:focus-visible, button:focus-visible, summary, [role=button]") && !target.closest("[data-canvas-frame]")) return;
        e.preventDefault();
        return setHand(true);
      }
      const action = shortcut(e);
      if (!action) return;
      e.preventDefault();
      action();
    },
    { signal },
  );
  window.addEventListener(
    "keyup",
    (e) => {
      if (e.key === "Control") ctrlHeld = false;
      if (e.key !== " " || !hand) return;
      e.preventDefault();
      setHand(false);
    },
    { signal },
  );
  window.addEventListener(
    "blur",
    () => {
      ctrlHeld = false;
      setHand(false);
    },
    { signal },
  );

  return () => {
    off.abort();
    if (current === camera) current = null;
  };
}
