/** Reads wheel events, which mice, trackpads and browsers all report differently. */
import { clamp } from "./view.ts";

/** What a wheel event says, from the page or forwarded by a mockup (CONTRACT.md §6). */
export interface Wheel {
  deltaX: number;
  deltaY: number;
  /** 0 pixels, 1 lines, 2 pages. */
  deltaMode: number;
  /** Units of 120 for a mouse with a clicking wheel. */
  wheelDeltaX?: number;
  wheelDeltaY?: number;
}
const UNIT = [1, 32, 800];

export function pixels({ deltaX, deltaY, deltaMode }: Wheel): { x: number; y: number } {
  const unit = UNIT[deltaMode] ?? 1;
  return { x: deltaX * unit, y: deltaY * unit };
}

/** A mouse wheel moves in big steps, which need smoothing. Trackpads are smooth already. */
export function isStep(wheel: Wheel): boolean {
  if (wheel.deltaMode !== 0) return true;
  const { x, y } = pixels(wheel);
  const ticks = wheel.wheelDeltaY || wheel.wheelDeltaX || 0;
  return ticks !== 0 && ticks % 120 === 0 && Math.max(Math.abs(x), Math.abs(y)) >= 50;
}

/** Browsers report a trackpad pinch as a wheel with Ctrl, in much smaller amounts than a real wheel. */
export function zoomFactor(wheel: Wheel, ctrlHeld: boolean): number {
  const { x, y } = pixels(wheel);
  const amount = y || x;
  const pinch = !ctrlHeld && Math.abs(amount) < 50;
  return clamp(Math.exp(-amount * (pinch ? 0.01 : 0.002)), 0.5, 2);
}

/** A wheel message from a mockup, or null when it isn't a proper one. Mockups are untrusted. */
export function readWheel(data: Record<string, unknown>): (Wheel & { x: number; y: number }) | null {
  const { x, y, deltaX, deltaY, deltaMode, wheelDeltaX = 0, wheelDeltaY = 0 } = data;
  const all = { x, y, deltaX, deltaY, deltaMode, wheelDeltaX, wheelDeltaY };
  return Object.values(all).every((n) => Number.isFinite(n)) ? (all as Wheel & { x: number; y: number }) : null;
}
