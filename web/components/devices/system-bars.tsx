/** What the device itself puts on its screen: status bar, menu bar or taskbar, the camera's cutout and the home indicator. */
import type { CSSProperties } from "react";
import type { PageArea } from "@core/display.ts";
import type { Device, OrientationSpec } from "@core/schema.ts";
import { cx } from "../ui/cx.ts";
import styles from "./bars.module.css";

interface Props {
  device: Device;
  spec: OrientationSpec;
  area: PageArea;
}

export function SystemBars({ device, spec, area }: Props) {
  const { bars, screen } = area;
  const desktop = device.kind === "laptop" || device.kind === "desktop";
  return (
    <>
      {bars && desktop && bars.status > 0 && <MenuBar height={bars.status} />}
      {bars && desktop && bars.system > 0 && <Taskbar height={bars.system} />}
      {bars && !desktop && bars.status > 0 && <div className={styles.strip} style={{ top: 0, height: bars.status }} />}
      {bars && !desktop && bars.system > 0 && <div className={styles.strip} style={{ bottom: 0, height: bars.system }} />}
      {spec.statusBar.style !== "none" && spec.statusBar.height > 0 && <StatusBar device={device} spec={spec} />}
      <Cutout spec={spec} />
      {spec.homeIndicator && <HomeIndicator android={device.platform === "android"} tablet={device.kind === "tablet"} width={screen.width} bottom={spec.safeArea.bottom} />}
    </>
  );
}

/** Time and icons sit where the platform puts them: beside the cutout, or in the bar's corners. */
function StatusBar({ device, spec }: Omit<Props, "area">) {
  const { cutout, viewport, statusBar, safeArea } = spec;
  const { width } = viewport;
  const height = statusBar.height;
  const cut = cutout.type !== "none" && cutout.edge === "top" ? cutout : null;
  const middle = !cut ? height / 2 : cut.type === "island" ? cut.inset + cut.height / 2 : cut.type === "punch-hole" ? cut.inset + cut.diameter / 2 : height / 2 + 3;

  if (statusBar.style === "android") {
    // Clear of the rounded corners, and in landscape of the camera.
    const pad = Math.max(16, device.screenRadius * 0.48);
    return (
      <>
        <span className={styles.time} style={{ left: pad + safeArea.left, top: middle, transform: "translateY(-50%)", font: "500 14px Roboto, system-ui, sans-serif" }}>
          12:30
        </span>
        <span className={styles.icons} style={{ right: pad + safeArea.right, top: middle, gap: 5 }}>
          <Wifi size={15} />
          <Signal height={11} />
          <Battery width={22} />
        </span>
      </>
    );
  }
  const font = (size: number) => `600 ${size}px -apple-system, "SF Pro Text", system-ui, sans-serif`;
  if (cut && cut.type !== "punch-hole") {
    // The time and the icons are centred in the ears beside the cutout, both a little to the right.
    const ear = (width - cut.width) / 2;
    const large = width >= 420;
    return (
      <>
        <span className={styles.time} style={{ left: ear / 2 + 4, top: middle, font: font(large ? 18 : 17) }}>
          9:41
        </span>
        <span className={styles.icons} style={{ left: width - ear / 2, top: middle, gap: 6, transform: "translate(-50%, -50%)" }}>
          <Signal height={large ? 13 : 12} />
          <Wifi size={large ? 18 : 17} />
          <Battery width={large ? 29 : 27} />
        </span>
      </>
    );
  }
  if (device.kind === "phone") {
    return (
      <>
        <span className={styles.icons} style={{ left: 7, top: middle, gap: 5 }}>
          <Signal height={10} />
          <Wifi size={14} />
        </span>
        <span className={styles.time} style={{ left: width / 2, top: middle, font: font(12) }}>
          9:41
        </span>
        <span className={styles.icons} style={{ right: 7, top: middle }}>
          <Battery width={23} />
        </span>
      </>
    );
  }
  const pad = Math.max(16, device.screenRadius * 0.8);
  return (
    <>
      <span className={styles.time} style={{ left: pad, top: middle, transform: "translateY(-50%)", font: font(13) }}>
        9:41
      </span>
      <span className={styles.icons} style={{ right: pad, top: middle, gap: 6 }}>
        <Wifi size={15} />
        <Battery width={24} />
      </span>
    </>
  );
}

function MenuBar({ height }: { height: number }) {
  return (
    <div className={cx(styles.strip, styles.row, styles.menu, styles.edgeBelow)} style={{ top: 0, height }}>
      <i className={styles.mark} />
      <b>Browser</b>
      <span>File</span>
      <span>Edit</span>
      <span>View</span>
      <span>Window</span>
      <span className={styles.grow} />
      <Battery width={24} />
      <Wifi size={15} />
      <span>Tue 9:41</span>
    </div>
  );
}

function Taskbar({ height }: { height: number }) {
  return (
    <div className={cx(styles.strip, styles.row, styles.taskbar)} style={{ bottom: 0, height }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} />
      ))}
      <span className={styles.clock}>
        <span>9:41</span>
        <span>09/06/2026</span>
      </span>
    </div>
  );
}

function Cutout({ spec: { cutout, viewport } }: { spec: OrientationSpec }) {
  if (cutout.type === "none") return null;
  const { edge } = cutout;
  const across = edge === "top" || edge === "bottom";
  const [length, depth, inset] =
    cutout.type === "island" ? [cutout.width, cutout.height, cutout.inset] : cutout.type === "punch-hole" ? [cutout.diameter, cutout.diameter, cutout.inset] : [cutout.width, cutout.depth, 0];
  const start = cutout.type === "punch-hole" && cutout.offset !== "center" ? cutout.offset : ((across ? viewport.width : viewport.height) - length) / 2;
  const r = Math.min(depth, 20);
  const notch = { top: `0 0 ${r}px ${r}px`, bottom: `${r}px ${r}px 0 0`, left: `0 ${r}px ${r}px 0`, right: `${r}px 0 0 ${r}px` };
  const style: CSSProperties = {
    [edge]: inset,
    [across ? "left" : "top"]: start,
    width: across ? length : depth,
    height: across ? depth : length,
    borderRadius: cutout.type === "notch" ? notch[edge] : depth / 2,
  };
  return <div className={styles.cutout} style={style} />;
}

function HomeIndicator({ android, tablet, width: screen, bottom }: { android: boolean; tablet: boolean; width: number; bottom: number }) {
  // Android's gesture bar has one size, in the middle of its strip; Apple's grows with the screen and keeps close to the edge.
  const width = android ? 108 : Math.min(tablet ? 320 : 250, screen * 0.355);
  const height = android ? 4 : 5;
  return <div className={styles.home} style={{ left: (screen - width) / 2, bottom: android ? Math.max(4, (bottom - height) / 2) : tablet ? 6 : 8, width, height }} />;
}

const Signal = ({ height }: { height: number }) => (
  <svg width={height * 1.55} height={height} viewBox="0 0 17 11" fill="currentColor" aria-hidden>
    <rect y="7" width="3" height="4" rx="0.8" />
    <rect x="4.6" y="5" width="3" height="6" rx="0.8" />
    <rect x="9.2" y="2.5" width="3" height="8.5" rx="0.8" />
    <rect x="13.8" width="3" height="11" rx="0.8" />
  </svg>
);

const Wifi = ({ size }: { size: number }) => (
  <svg width={size} height={size * 0.75} viewBox="0 0 16 12" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
    <path d="M1 4.4a10 10 0 0 1 14 0M3.7 7.2a6.1 6.1 0 0 1 8.6 0" />
    <path d="M8 11.6 5.9 9.4a3 3 0 0 1 4.2 0Z" fill="currentColor" stroke="none" />
  </svg>
);

const Battery = ({ width }: { width: number }) => (
  <svg width={width} height={width * 0.48} viewBox="0 0 25 12" aria-hidden>
    <rect x="0.5" y="0.5" width="21" height="11" rx="3.2" fill="none" stroke="currentColor" strokeOpacity="0.4" />
    <rect x="2" y="2" width="18" height="8" rx="1.9" fill="currentColor" />
    <rect x="22.7" y="4" width="1.6" height="4" rx="0.8" fill="currentColor" fillOpacity="0.4" />
  </svg>
);
