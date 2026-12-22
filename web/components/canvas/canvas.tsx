"use client";
/**
 * The surface every mockup is shown on. Children are laid out at their real size (1 CSS pixel = 1 device pixel);
 * the canvas scales and moves them. `view.ts` has the maths, `camera.ts` the movement and `input.ts` the gestures.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cx } from "../ui/cx.ts";
import { follow, place } from "../ui/place.ts";
import { onSlide } from "../ui/slide.ts";
import { Camera } from "./camera.ts";
import styles from "./canvas.module.css";
import { FrameContext, type FrameHost } from "./frame-context.ts";
import { connect } from "./input.ts";
import { clamp, type Inset } from "./view.ts";
import { isStep, zoomFactor, type Wheel } from "./wheel.ts";

export { ZoomControls } from "./zoom-controls.tsx";

export interface CanvasView {
  /** 1 is real size; 0 before the first fit. For styles inside the canvas, use `var(--canvas-scale)`. */
  scale: number;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Zooms to a scale around the centre. */
  zoomTo: (scale: number) => void;
  /** Shows everything. */
  fit: () => void;
  /** Centres a `CanvasFrame` and zooms to it. */
  focus: (id: string) => void;
  /** The `CanvasFrame` that is interactive now. */
  active: string | null;
  /** Gives the interactive frame back to the canvas. */
  leave: () => void;
}
const Context = createContext<CanvasView | null>(null);
export function useCanvas(): CanvasView {
  const value = useContext(Context);
  if (!value) throw new Error("useCanvas needs <Canvas>");
  return value;
}

/** For the frames. Apart from the view, so that zooming doesn't render them. */
interface Frames {
  active: string | null;
  activate: (id: string) => void;
  leave: () => void;
  zoom: (wheel: Wheel, x: number, y: number) => void;
  reveal: (el: Element) => void;
  focus: (el: Element) => void;
  /** Where `CanvasFloat` draws. */
  over: RefObject<HTMLDivElement | null>;
  camera: RefObject<Camera | null>;
  inset: Inset;
}
const FramesContext = createContext<Frames | null>(null);

export interface CanvasProps {
  children: ReactNode;
  /** Controls drawn over the canvas, not moved by it. They can call `useCanvas()`. */
  overlay?: ReactNode;
  /** The view fits the content again when this changes. */
  fitKey: string;
  /** Space kept free of content when fitting, for the controls. */
  inset?: Inset;
  label: string;
  className?: string;
  style?: CSSProperties;
}
/** Room over a focused frame for its `CanvasFloat`. */
const FLOAT = 46;
/** A click that may still become a double one keeps the mockup covered this long. */
const DOUBLE = 350;
/** The two clicks of a double one are never further apart. */
const DRIFT = 5;
const NO_INSET = { top: 32, right: 32, bottom: 32, left: 32 };

export function Canvas({ children, overlay, fitKey, inset = NO_INSET, label, className, style }: CanvasProps) {
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const camera = useRef<Camera>(null);
  const [scale, setScale] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const leave = useCallback(() => setActive(null), []);
  const { top, right, bottom, left } = inset;

  useLayoutEffect(() => {
    const el = root.current!;
    const cam = new Camera(el, content.current!, NO_INSET, setScale);
    camera.current = cam;
    const observer = new ResizeObserver(() => cam.resized());
    observer.observe(el);
    observer.observe(content.current!);
    const disconnect = connect(cam, { overlay: () => over.current, active: () => el.querySelector("[data-canvas-frame][data-active]"), leave });
    const off = onSlide(() => cam.resized());
    return () => {
      off();
      disconnect();
      observer.disconnect();
      cam.dispose();
    };
  }, [leave]);
  useLayoutEffect(() => camera.current?.setInset({ top, right, bottom, left }), [top, right, bottom, left]);
  useLayoutEffect(() => {
    camera.current?.reset();
    leave();
  }, [fitKey, leave]);

  const actions = useMemo(
    () => ({
      zoomIn: () => camera.current?.zoomStep(1),
      zoomOut: () => camera.current?.zoomStep(-1),
      zoomTo: (to: number) => camera.current?.zoomTo(to),
      fit: () => camera.current?.fit(),
      focus: (id: string) => {
        const el = content.current?.querySelector(`[data-canvas-frame="${CSS.escape(id)}"]`);
        if (el) camera.current?.focus(el, FLOAT);
      },
      leave,
    }),
    [leave],
  );
  const view = useMemo<CanvasView>(() => ({ ...actions, scale, active }), [actions, scale, active]);
  const frames = useMemo<Frames>(
    () => ({
      active,
      activate: setActive,
      leave,
      zoom: (wheel, x, y) => {
        const cam = camera.current;
        cam?.zoomBy(zoomFactor(wheel, false), cam.toLocal({ x, y }), isStep(wheel));
      },
      reveal: (el) => camera.current?.reveal(el),
      focus: (el) => camera.current?.focus(el, FLOAT),
      over,
      camera,
      inset: { top, right, bottom, left },
    }),
    [active, leave, top, right, bottom, left],
  );
  return (
    <Context value={view}>
      <FramesContext value={frames}>
        <div ref={root} className={cx(styles.canvas, className)} style={style} role="group" aria-label={label}>
          <div ref={content} className={styles.content} data-glide="size">
            {children}
          </div>
          {overlay && (
            <div ref={over} className={styles.overlay}>
              {overlay}
            </div>
          )}
        </div>
      </FramesContext>
    </Context>
  );
}

/**
 * Wraps a mockup. The canvas can be moved from on top of it; one click makes it interactive, and a click outside or
 * Escape gives it back to the canvas; a double click also centres it and zooms to it. With `onOpen`, a click opens it
 * instead. Keep captions and links outside it. What handles a press by itself needs `data-canvas-own`, and the canvas then
 * only moves with the wheel, two fingers, Space or the middle button.
 */
export function CanvasFrame({ id, label, onOpen, locked = false, children }: { id: string; /** The mockup can't become interactive, and gives up being so. */ locked?: boolean; /** Names the mockup for screen readers. */ label?: string; onOpen?: () => void; children: ReactNode }) {
  const frames = useContext(FramesContext);
  if (!frames) throw new Error("CanvasFrame needs <Canvas>");
  const { activate, leave, zoom, reveal, focus } = frames;
  const active = frames.active === id && !onOpen && !locked;
  useEffect(() => {
    if (locked && frames.active === id) leave();
  }, [locked, frames.active, id, leave]);
  const frame = useRef<HTMLDivElement>(null);
  const shield = useRef<HTMLButtonElement>(null);
  /** The mockup takes the pointer. A moment after it became active, so that the canvas sees a double click. */
  const [open, setOpen] = useState(false);
  const wait = useRef(DOUBLE);
  const pressed = useRef({ x: 0, y: 0 });
  useEffect(() => {
    if (!active) return setOpen(false);
    const timer = setTimeout(() => setOpen(true), wait.current);
    // Whoever moves on or scrolls isn't double-clicking.
    const el = shield.current!;
    const gone = new AbortController();
    const onMove = (e: PointerEvent) => Math.hypot(e.clientX - pressed.current.x, e.clientY - pressed.current.y) > DRIFT && setOpen(true);
    el.addEventListener("pointermove", onMove, { signal: gone.signal });
    el.addEventListener("wheel", () => setOpen(true), { passive: true, signal: gone.signal });
    return () => {
      clearTimeout(timer);
      gone.abort();
    };
  }, [active]);

  useEffect(() => {
    if (!open) return;
    const el = frame.current;
    const iframe = el?.querySelector("iframe");
    iframe?.focus({ preventScroll: true });
    return () => {
      if (!el?.isConnected) leave(); // The mockup is gone, so nothing is active.
      else if (document.activeElement === iframe) shield.current?.focus({ preventScroll: true });
    };
  }, [open, leave]);

  const host = useMemo<FrameHost>(() => ({ active, leave: () => active && leave(), zoom: (...at) => active && zoom(...at) }), [active, leave, zoom]);
  return (
    <div ref={frame} className={styles.frame} data-canvas-frame={id} data-active={active ? "" : undefined} data-open={active && open ? "" : undefined}>
      <FrameContext value={host}>{children}</FrameContext>
      <button
        ref={shield}
        type="button"
        className={cx(styles.shield, onOpen && styles.opens)}
        aria-label={`${onOpen ? "Open" : "Use"} ${label ?? "this mockup"}`}
        onClick={
          onOpen ??
          ((e) => {
            if (locked) return;
            wait.current = e.detail === 0 ? 0 : DOUBLE; // From the keyboard there is no second click to wait for.
            pressed.current = { x: e.clientX, y: e.clientY };
            activate(id);
          })
        }
        onDoubleClick={onOpen || locked ? undefined : () => frame.current && focus(frame.current)}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && reveal(e.currentTarget)}
      />
    </div>
  );
}

/**
 * Controls that belong to a `CanvasFrame`, shown while it is active: over its top edge, at a constant size, following it
 * and staying inside the canvas. Goes anywhere among the canvas's children, and needs the canvas to have an `overlay`.
 */
export function CanvasFloat({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const frames = useContext(FramesContext);
  if (!frames) throw new Error("CanvasFloat needs <Canvas>");
  if (frames.active !== id || !frames.over.current) return null;
  return createPortal(
    <Float id={id} label={label} frames={frames}>
      {children}
    </Float>,
    frames.over.current,
  );
}

/**
 * A panel beside something in the canvas, such as a pin, at a constant size. It follows it, turns to the side with room and
 * stays in the window. Goes anywhere among the canvas's children, and needs the canvas to have an `overlay`.
 */
export function CanvasCard({ anchor, className, children, ...rest }: { /** What to stand beside, asked again at every move. */ anchor: () => Element | null; className?: string; children: ReactNode; "aria-label": string }) {
  const frames = useContext(FramesContext);
  if (!frames) throw new Error("CanvasCard needs <Canvas>");
  const { over, camera } = frames;
  const ref = useRef<HTMLDivElement>(null);
  const find = useRef(anchor);
  find.current = anchor;
  const move = useCallback(() => {
    const at = find.current();
    if (ref.current && at) place(ref.current, at, "right", "start", 12);
  }, []);
  useLayoutEffect(move);
  useLayoutEffect(() => {
    const cam = camera.current;
    const stop = follow(ref.current!, move);
    cam?.moved.add(move);
    return () => {
      cam?.moved.delete(move);
      stop();
    };
  }, [camera, move]);
  return over.current && createPortal(
    <div ref={ref} className={cx(styles.card, className)} data-glide role="dialog" {...rest}>
      {children}
    </div>,
    over.current,
  );
}

function Float({ id, label, frames, children }: { id: string; label: string; frames: Frames; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { camera, inset } = frames;
  useLayoutEffect(() => {
    const cam = camera.current;
    const el = ref.current;
    const frame = cam?.root.querySelector(`[data-canvas-frame="${CSS.escape(id)}"]`);
    if (!cam || !el || !frame) return;
    const follow = () => {
      const r = frame.getBoundingClientRect();
      const { x, y } = cam.toLocal({ x: r.left, y: r.top });
      const { clientWidth: width, clientHeight: height } = cam.root;
      const left = clamp(x + (r.width - el.offsetWidth) / 2, 8, Math.max(8, width - el.offsetWidth - 8));
      const top = clamp(y - el.offsetHeight - 10, inset.top, Math.max(inset.top, height - inset.bottom - el.offsetHeight));
      el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    };
    follow();
    cam.moved.add(follow);
    const size = new ResizeObserver(follow);
    size.observe(el);
    size.observe(cam.root);
    return () => {
      cam.moved.delete(follow);
      size.disconnect();
    };
  }, [camera, id, inset]);
  return (
    <div ref={ref} className={styles.float} data-glide role="toolbar" aria-label={label}>
      <div>{children}</div>
    </div>
  );
}
