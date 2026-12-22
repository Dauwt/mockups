/** The browser around a page, drawn from its bar heights: generic shapes, with a neutral address. */
import type { ReactNode } from "react";
import type { BrowserBars as Bars, BrowserId, OrientationSpec } from "@core/schema.ts";
import { cx } from "../ui/cx.ts";
import { Icon, type IconName } from "../ui/icon.tsx";
import styles from "./bars.module.css";

const HOST = "localhost";

export function BrowserBars({ browser, bars, spec }: { browser: BrowserId; bars: Bars; spec: OrientationSpec }) {
  const sides = { left: spec.safeArea.left, right: spec.safeArea.right };
  const tabs = { top: bars.status, height: bars.tabs };
  const toolbar = { top: bars.status + bars.tabs, height: bars.toolbar };
  if (browser === "safari-iphone") return bars.bottom ? <FloatingBar height={bars.bottom} below={bars.system} /> : <FloatingRow {...toolbar} sides={sides} />;
  if (browser === "safari-ipad") return <TabletToolbar {...toolbar} />;
  if (browser === "chrome-android" || browser === "chrome-android-tablet") {
    return (
      <>
        {bars.tabs > 0 && <TabStrip {...tabs} />}
        <MobileToolbar {...toolbar} sides={sides} tablet={bars.tabs > 0} />
      </>
    );
  }
  return (
    <>
      <TabStrip {...tabs} window={browser === "chrome-macos" ? "left" : browser === "chrome-windows" ? "right" : undefined} />
      <DesktopToolbar {...toolbar} />
    </>
  );
}

interface Box {
  top: number;
  height: number;
}
type Sides = { left: number; right: number };

/** Icons spaced evenly, each in a box of `step` px. */
const Buttons = ({ icons, step, size }: { icons: IconName[]; step: number; size: number }) => (
  <span className={styles.buttons}>
    {icons.map((name) => (
      <span key={name} style={{ width: step, display: "grid", placeItems: "center" }}>
        <Icon name={name} size={size} className={name === "more" ? styles.dots : undefined} />
      </span>
    ))}
  </span>
);

function Address({ height, size, className, before, after }: { height: number; size: number; className?: string | undefined; before?: IconName; after?: IconName }) {
  return (
    <span className={cx(styles.address, styles.grow, className)} style={{ height, borderRadius: height / 2, padding: `0 ${height * 0.35}px`, gap: 8, fontSize: size }}>
      {before && <Icon name={before} size={size + 1} />}
      <span className={styles.grow} style={{ textAlign: after ? "center" : "left" }}>
        {HOST}
      </span>
      {after && <Icon name={after} size={size + 1} />}
    </span>
  );
}

const Round = ({ size, width = size, children }: { size: number; width?: number; children: ReactNode }) => (
  <span className={cx(styles.round, styles.float)} style={{ width, height: size, borderRadius: size / 2 }}>
    {children}
  </span>
);

/** An iPhone held upright: back, the address and the tabs float in one row at the bottom. */
function FloatingBar({ height, below }: { height: number; below: number }) {
  return (
    <div className={cx(styles.strip, styles.row)} style={{ bottom: below, height, alignItems: "flex-start", padding: "16px 34px 0", gap: 8 }}>
      <Round size={48}>
        <Icon name="chevronLeft" size={22} />
      </Round>
      <Address height={48} size={17} className={styles.float} before="sliders" after="restore" />
      <Round size={48}>
        <Icon name="copy" size={20} />
      </Round>
    </div>
  );
}

/** An iPhone on its side: the same controls in one row at the top. */
function FloatingRow({ top, height, sides }: Box & { sides: Sides }) {
  return (
    <div className={cx(styles.strip, styles.row)} style={{ top, height, padding: `0 ${sides.right + 10}px 0 ${sides.left + 10}px`, gap: 12, justifyContent: "space-between" }}>
      <Round size={44}>
        <Icon name="chevronLeft" size={20} />
      </Round>
      <span className={styles.row} style={{ flex: "0 1 318px", minWidth: 0 }}>
        <Address height={44} size={16} className={styles.float} before="sliders" after="restore" />
      </span>
      <Round size={44} width={132}>
        <Buttons icons={["external", "plus", "copy"]} step={42} size={19} />
      </Round>
    </div>
  );
}

function TabletToolbar({ top, height }: Box) {
  return (
    <div className={cx(styles.strip, styles.row, styles.edgeBelow)} style={{ top, height, padding: "0 14px", justifyContent: "space-between" }}>
      <Buttons icons={["panelLeft", "chevronLeft", "chevronRight"]} step={42} size={20} />
      <span className={styles.row} style={{ flex: "0 1 46%", minWidth: 0 }}>
        <Address height={36} size={15} before="sliders" after="restore" />
      </span>
      <Buttons icons={["external", "plus", "copy"]} step={42} size={20} />
    </div>
  );
}

function MobileToolbar({ top, height, sides, tablet }: Box & { sides: Sides; tablet: boolean }) {
  return (
    <div className={cx(styles.strip, styles.row, styles.edgeBelow)} style={{ top, height, padding: `0 ${sides.right + 4}px 0 ${sides.left + 4}px`, gap: 4 }}>
      <Buttons icons={tablet ? ["arrowLeft", "arrowRight", "restore"] : ["home"]} step={44} size={20} />
      <Address height={40} size={15} before="sliders" />
      <Buttons icons={["plus"]} step={44} size={20} />
      {!tablet && (
        <span className={styles.buttons}>
          <span className={styles.counter}>1</span>
        </span>
      )}
      <Buttons icons={["more"]} step={44} size={20} />
    </div>
  );
}

function TabStrip({ top, height, window }: Box & { window?: "left" | "right" | undefined }) {
  return (
    <div className={cx(styles.strip, styles.row, styles.tabStrip)} style={{ top, height, padding: "0 12px", gap: 10 }}>
      {window === "left" && (
        <span className={styles.lights} style={{ marginRight: 6 }}>
          <i />
          <i />
          <i />
        </span>
      )}
      <span className={styles.tab} style={{ width: 220, height: height - 6 }}>
        <i className={styles.favicon} />
        <span className={styles.grow}>{HOST}</span>
        <Icon name="close" size={12} />
      </span>
      <Buttons icons={["plus"]} step={24} size={15} />
      <span className={styles.grow} />
      {window === "right" && <Buttons icons={["minus", "page", "close"]} step={42} size={13} />}
    </div>
  );
}

function DesktopToolbar({ top, height }: Box) {
  return (
    <div className={cx(styles.strip, styles.row, styles.edgeBelow)} style={{ top, height, padding: "0 10px", gap: 8 }}>
      <Buttons icons={["arrowLeft", "arrowRight", "restore"]} step={34} size={17} />
      <Address height={34} size={14} before="sliders" />
      <span className={styles.buttons} style={{ gap: 6, paddingLeft: 6 }}>
        <i className={styles.avatar} />
      </span>
      <Buttons icons={["more"]} step={30} size={17} />
    </div>
  );
}
