import { createContext } from "react";
import type { Wheel } from "./wheel.ts";

/** What a device frame needs from the canvas frame around it. Null outside a canvas. */
export interface FrameHost {
  /** The mockup has the pointer and the keyboard. */
  active: boolean;
  leave: () => void;
  /** Zooms for a wheel inside the mockup. `x` and `y` are the window's coordinates. */
  zoom: (wheel: Wheel, x: number, y: number) => void;
}
export const FrameContext = createContext<FrameHost | null>(null);
