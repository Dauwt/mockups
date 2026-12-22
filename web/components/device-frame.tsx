"use client";
/**
 * A live mockup in a device drawn from its definition (CONTRACT.md §8), and
 * the messages between them. `devices/` draws the device and its bars.
 */
import { useContext, useEffect, useRef } from "react";
import { frameSize, pageArea } from "@core/display.ts";
import type { Device, Display, Orientation } from "@core/schema.ts";
import { FrameContext } from "./canvas/frame-context.ts";
import { readWheel } from "./canvas/wheel.ts";
import type { FrameLink } from "@/lib/frame-link.ts";
import { DeviceDrawing } from "./devices/device-drawing.tsx";
import { MockupIframe } from "./mockup-iframe.tsx";

export { frameSize };

export interface FrameProps {
  device: Device;
  orientation: Orientation;
  src: string;
  theme: "light" | "dark";
  chrome: boolean;
  /** Must be the value the `src` was built with. */
  display?: Display;
  /** Leave it out inside a canvas, which does the scaling. */
  scale?: number;
  frameId: string;
  onMessage?: (data: { type: string; query?: string; hash?: string; theme?: string }) => void;
  reloadKey?: string | number;
  /** For asking the mockup about its elements. */
  link?: FrameLink;
}

export function DeviceFrame({ device, orientation, src, theme, chrome, display = "app", scale = 1, frameId, onMessage, reloadKey, link }: FrameProps) {
  const { page } = pageArea(device, orientation, display)!;
  const ref = useRef<HTMLIFrameElement>(null);

  const host = useContext(FrameContext);
  const latest = useRef({ onMessage, host });
  latest.current = { onMessage, host };

  /** Greets the mockup, once it is there: before that the frame is an empty page of the app's own origin. */
  const hello = () => {
    try {
      if (ref.current?.contentWindow?.location.href) return;
    } catch {
      // Another origin, so the mockup is in.
    }
    try {
      const target = new URL(src).origin;
      const post = (message: Record<string, unknown>) => ref.current?.contentWindow?.postMessage({ ...message, frame: frameId }, target);
      post({ type: "mk:hello" });
      link?.connect(post);
    } catch {
      // Invalid src; nothing to greet.
    }
  };

  useEffect(() => {
    const handler = (e: MessageEvent) => {
      const iframe = ref.current;
      if (!iframe || e.source !== iframe.contentWindow) return;
      const data = e.data as { type?: string; frame?: string } & Record<string, unknown>;
      if (!data || data.frame !== frameId || typeof data.type !== "string" || !data.type.startsWith("mk:")) return;
      const { onMessage, host } = latest.current;
      if (link?.receive(data)) return;
      if (data.type === "mk:escape") host?.leave();
      else if (data.type === "mk:wheel") {
        const wheel = readWheel(data);
        const at = iframe.getBoundingClientRect();
        const zoom = at.width / iframe.offsetWidth;
        if (wheel) host?.zoom(wheel, at.left + wheel.x * zoom, at.top + wheel.y * zoom);
      } else if (data.type !== "mk:comment" || host?.active) onMessage?.(data as { type: string });
    };
    window.addEventListener("message", handler);
    hello(); // The frame may have loaded before this ran.
    return () => {
      window.removeEventListener("message", handler);
      link?.close();
    };
  }, [frameId, link]);

  return (
    <DeviceDrawing device={device} orientation={orientation} display={display} theme={theme} chrome={chrome} scale={scale}>
      <MockupIframe
        key={reloadKey}
        ref={ref}
        src={src}
        title={`${device.name} ${orientation}`}
        onLoad={hello}
        tabIndex={host && !host.active ? -1 : undefined}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"
        style={{ border: 0, width: page.width, height: page.height, display: "block" }}
      />
    </DeviceDrawing>
  );
}
