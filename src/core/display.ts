/**
 * How much of a device's screen a page gets (CONTRACT.md §8). The one place that
 * works it out, for the viewer, the CLI and the links; it also runs in the
 * browser, so no Node imports.
 */
import type { BrowserBars, BrowserId, Device, Display, Insets, Orientation, OrientationSpec, ResolvedRound } from "./schema.ts";

export const DEFAULT_DISPLAY: Display = "browser";

type ProfileBars = Pick<BrowserBars, "tabs" | "toolbar" | "bottom"> & {
  /** The system's strip at the top; without it, the device's own status bar. */
  status?: number;
  /** The system's strip at the bottom that the page never reaches; "safe" is the device's own inset. */
  system: number | "safe";
};

const same = (bars: ProfileBars): Record<Orientation, ProfileBars> => ({ portrait: bars, landscape: bars });

/** The bars of each browser with nothing scrolled, in CSS px. A phone hides some of them while scrolling; that isn't simulated. */
export const BROWSERS: Record<BrowserId, { name: string; bars: Record<Orientation, ProfileBars>; sources: string[]; notes: string }> = {
  "safari-iphone": {
    name: "Safari",
    bars: {
      portrait: { tabs: 0, toolbar: 0, bottom: 98, system: 0 },
      landscape: { tabs: 0, toolbar: 64, bottom: 0, system: 0 },
    },
    sources: ["https://github.com/vinenastudio/knobs/pull/42"],
    notes:
      "iOS 26 and 27, compact layout (the default), measured in the simulator: innerHeight is 714 on a 402 x 874 screen. The bar floats, and the real page is painted behind it, but innerHeight, dvh and fixed elements end above it, so the page ends there here too. In portrait the 98 includes the home indicator. In landscape a page with viewport-fit=cover runs edge to edge, with safe areas.",
  },
  "safari-ipad": {
    name: "Safari",
    bars: same({ tabs: 0, toolbar: 50, bottom: 0, system: 0 }),
    sources: ["https://developer.apple.com/forums/thread/735055", "https://gist.github.com/mfehrenbach/aaf646bee2e8880b5142d92e20b633d4"],
    notes: "One tab open, so no tab strip (33 more with several). Estimated: 50 was measured on iPadOS 16 and 17; no measurement of iPadOS 26 and later was found.",
  },
  "chrome-android": {
    name: "Chrome",
    bars: same({ tabs: 0, toolbar: 56, bottom: 0, system: "safe" }),
    sources: ["https://github.com/vinenastudio/knobs/blob/main/packages/devknobs/src/engine/browserui.ts"],
    notes: "The address bar is at the top, and Chrome paints the gesture area below the page. Estimated: landscape keeps the same two bars.",
  },
  "chrome-android-tablet": {
    name: "Chrome",
    bars: same({ tabs: 40, toolbar: 56, bottom: 0, system: "safe" }),
    sources: ["https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/android/toolbar/java/res/values-sw600dp/dimens.xml"],
    notes: "The tab strip of 40 is Chromium's tab_strip_height for wide screens. Estimated: the toolbar keeps the phone's 56.",
  },
  "chrome-macos": {
    name: "Chrome",
    bars: same({ status: 33, tabs: 41, toolbar: 46, bottom: 0, system: 0 }),
    sources: ["https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/layout_constants.cc", "https://github.com/ai-ecoverse/slicc/issues/3271", "https://notchbay.com/blog/macbook-notch-size/"],
    notes: "Tab strip and toolbar from Chromium's layout constants; together the 87 measured on a Mac. Estimated: the menu bar is 33 on a MacBook with a notch of 32. The window fills the screen, with the Dock hidden.",
  },
  "chrome-windows": {
    name: "Chrome",
    bars: same({ status: 0, tabs: 41, toolbar: 46, bottom: 0, system: 48 }),
    sources: ["https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/layout_constants.cc", "https://www.tomshardware.com/how-to/change-taskbar-icon-size-windows-11"],
    notes: "A maximised window above the Windows 11 taskbar.",
  },
  "chrome-desktop": {
    name: "Chrome",
    bars: same({ status: 0, tabs: 41, toolbar: 46, bottom: 0, system: 0 }),
    sources: ["https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/ui/layout_constants.cc"],
    notes: "The browser's own bars only: a generic display has no operating system to draw.",
  },
};

/** The bars around a page in one orientation: the device's own numbers, or its browser profile applied to it. */
export function browserBars(device: Device, orientation: Orientation): BrowserBars | null {
  const spec = device.orientations[orientation];
  if (!spec || !device.browser) return null;
  if (spec.browser) return spec.browser;
  const { status, tabs, toolbar, bottom, system } = BROWSERS[device.browser].bars[orientation];
  return {
    status: status ?? Math.max(spec.statusBar.height, spec.safeArea.top),
    tabs,
    toolbar,
    bottom,
    system: system === "safe" ? spec.safeArea.bottom : system,
  };
}

export interface PageArea {
  /** The mode that applies: `app` when the device has no browser. */
  display: Display;
  screen: { width: number; height: number };
  /** Where the page is on the screen. Its size is the page's viewport. */
  page: { x: number; y: number; width: number; height: number };
  /** Insets left inside the page. */
  safeArea: Insets;
  bars: BrowserBars | null;
}

export function pageArea(device: Device, orientation: Orientation, display: Display): PageArea | null {
  const spec = device.orientations[orientation];
  if (!spec) return null;
  const { width, height } = spec.viewport;
  const screen = { width, height };
  const bars = display === "browser" ? browserBars(device, orientation) : null;
  const top = bars ? bars.status + bars.tabs + bars.toolbar : 0;
  const below = bars ? bars.bottom + bars.system : 0;
  // Bars that would leave no page describe some other screen.
  if (!bars || height - top - below < 1) return { display: "app", screen, page: { x: 0, y: 0, width, height }, safeArea: spec.safeArea, bars: null };
  return {
    display: "browser",
    screen,
    page: { x: 0, y: top, width, height: height - top - below },
    // A bar on an edge keeps the page clear of what is there.
    safeArea: { ...spec.safeArea, top: top ? 0 : spec.safeArea.top, bottom: below ? 0 : spec.safeArea.bottom },
    bars,
  };
}

/** Size of a drawn device: the whole body, or only the page without its chrome. */
export function frameSize(device: Device, orientation: Orientation, chrome: boolean, display: Display = "app"): { width: number; height: number } {
  const { screen, page } = pageArea(device, orientation, display)!;
  if (!chrome) return { width: page.width, height: page.height };
  return { width: screen.width + device.bezel.width * 2, height: screen.height + device.bezel.width * 2 };
}

/** Writes the numbers of the browser profile into a definition, so a snapshot keeps them when the profile changes. */
export function freezeBrowser(device: Device): Device {
  const freeze = (o: Orientation): OrientationSpec | undefined => {
    const spec = device.orientations[o];
    const bars = browserBars(device, o);
    return spec && bars ? { ...spec, browser: bars } : spec;
  };
  const [portrait, landscape] = [freeze("portrait"), freeze("landscape")];
  return { ...device, orientations: { ...(portrait ? { portrait } : {}), ...(landscape ? { landscape } : {}) } };
}

/** A definition from before browsers were described takes its browser from the built-in device of that id. */
export function withBrowser(device: Device, builtin: ReadonlyMap<string, Device>): Device {
  const browser = device.browser === undefined ? builtin.get(device.id)?.browser : undefined;
  return browser ? { ...device, browser } : device;
}

/** What a round is shown as: the reviewer's choice, then the set's, then a browser. */
export const displayOf = (round: Pick<ResolvedRound, "display">, chosen?: Display | null): Display => chosen ?? round.display ?? DEFAULT_DISPLAY;
