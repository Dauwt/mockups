/** The body of a device around a page: bezel, rounded screen, and the bars of the system and the browser. */
import type { CSSProperties, ReactNode } from "react";
import { frameSize, pageArea } from "@core/display.ts";
import type { Device, Display, Orientation, Theme } from "@core/schema.ts";
import bars from "./bars.module.css";
import { BrowserBars } from "./browser-bars.tsx";
import { SystemBars } from "./system-bars.tsx";

export interface DrawingProps {
  device: Device;
  orientation: Orientation;
  display: Display;
  scale: number;
  theme?: Theme;
  /** Without it, only the page is shown. */
  chrome?: boolean;
  /** The page, at the size `pageArea` gives it. */
  children?: ReactNode;
}

export function DeviceDrawing({ device, orientation, display, scale, theme = "light", chrome = true, children }: DrawingProps) {
  const spec = device.orientations[orientation]!;
  const area = pageArea(device, orientation, display)!;
  const { page } = area;
  const screen = chrome ? area.screen : page;
  const bezel = chrome ? device.bezel.width : 0;
  const outer = frameSize(device, orientation, chrome, display);
  return (
    <div style={{ width: outer.width * scale, height: outer.height * scale, flex: "none" }}>
      <div
        data-frame-root
        style={{
          width: outer.width,
          height: outer.height,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
          position: "relative",
          borderRadius: chrome ? (device.bezel.radius ?? device.screenRadius + bezel) : 0,
          background: chrome ? device.bezel.color : "transparent",
          boxShadow: chrome ? "0 0 0 1px rgba(255,255,255,.08) inset, 0 18px 40px -18px rgba(0,0,0,.55)" : "0 0 0 1px rgba(0,0,0,.15)",
        }}
      >
        {chrome && spec.buttons?.map((b, i) => <Button key={i} b={b} bezel={bezel} outer={outer} />)}
        <div style={{ position: "absolute", left: bezel, top: bezel, width: screen.width, height: screen.height, borderRadius: chrome ? device.screenRadius : 0, overflow: "hidden", background: theme === "dark" ? "#000" : "#fff" }}>
          <div style={{ position: "absolute", left: chrome ? page.x : 0, top: chrome ? page.y : 0, width: page.width, height: page.height }}>{children}</div>
          {chrome && (
            <div className={bars.bars} data-theme={theme} aria-hidden>
              {device.browser && area.bars && <BrowserBars browser={device.browser} bars={area.bars} spec={spec} />}
              <SystemBars device={device} spec={spec} area={area} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Button({ b, bezel, outer }: { b: { edge: string; offset: number; length: number }; bezel: number; outer: { width: number; height: number } }) {
  const t = 3;
  const s: CSSProperties = { position: "absolute", background: "#2a2a2c", borderRadius: 2 };
  if (b.edge === "left") Object.assign(s, { left: -t, top: bezel + b.offset, width: t, height: b.length });
  else if (b.edge === "right") Object.assign(s, { left: outer.width, top: bezel + b.offset, width: t, height: b.length });
  else if (b.edge === "top") Object.assign(s, { top: -t, left: bezel + b.offset, height: t, width: b.length });
  else Object.assign(s, { top: outer.height, left: bezel + b.offset, height: t, width: b.length });
  return <div style={s} />;
}
