/** A device from the few numbers a person knows about it (CONTRACT.md §8). No Node imports: the UI previews it live. */
import type { BrowserId, Device, OrientationSpec } from "./schema.ts";
import { slug } from "./slug.ts";

export interface CustomDevice {
  name: string;
  kind: Device["kind"];
  /** The whole screen in CSS px; phones and tablets are described upright. */
  width: number;
  height: number;
  dpr: number;
  screenRadius: number;
  /** Draws a browser around the page. Without it, the page has the whole screen. */
  browser: boolean;
}

export type CustomField = keyof CustomDevice;

const LIMITS = { width: [200, 6000], height: [200, 6000], dpr: [0.5, 5], screenRadius: [0, 200] } as const;
const BROWSER: Record<Device["kind"], BrowserId> = { phone: "chrome-android", tablet: "chrome-android-tablet", laptop: "chrome-windows", desktop: "chrome-desktop" };
const BEZEL: Record<Device["kind"], number> = { phone: 12, tablet: 32, laptop: 18, desktop: 12 };

/** What is wrong with each field, in words to show beside it. */
export function checkCustomDevice(input: CustomDevice, taken: (id: string) => boolean): Partial<Record<CustomField, string>> {
  const problems: Partial<Record<CustomField, string>> = {};
  if (!input.name.trim()) problems.name = "Give the device a name.";
  else if (!/[a-z0-9]/.test(slug(input.name)) || slug(input.name) === "untitled") problems.name = "Use at least one letter or number.";
  else if (taken(slug(input.name))) problems.name = "There is already a device with this name.";
  for (const [field, [min, max]] of Object.entries(LIMITS) as [keyof typeof LIMITS, readonly [number, number]][]) {
    const value = input[field];
    if (!Number.isFinite(value) || value < min || value > max) problems[field] = `Between ${min} and ${max}.`;
    else if ((field === "width" || field === "height") && !Number.isInteger(value)) problems[field] = "Use a whole number.";
  }
  if (!problems.screenRadius && !problems.width && !problems.height && input.screenRadius > Math.min(input.width, input.height) / 2) problems.screenRadius = "Too round for this screen.";
  return problems;
}

export function customDevice(input: CustomDevice): Device {
  const { kind, dpr, screenRadius, browser } = input;
  const mobile = kind === "phone" || kind === "tablet";
  const bar = mobile && browser ? 24 : 0;
  const spec = (width: number, height: number): OrientationSpec => ({
    viewport: { width, height },
    safeArea: { top: bar, right: 0, bottom: bar, left: 0 },
    statusBar: { style: bar ? "android" : "none", height: bar },
    homeIndicator: bar > 0,
    cutout: { type: "none" },
  });
  const [short, long] = [Math.min(input.width, input.height), Math.max(input.width, input.height)];
  return {
    schema: 1,
    id: slug(input.name),
    name: input.name.trim(),
    kind,
    platform: mobile ? "android" : kind === "laptop" ? "windows" : "generic",
    dpr,
    screenRadius,
    bezel: { width: BEZEL[kind], color: "#1d1d1f", ...(mobile ? {} : { radius: Math.max(screenRadius, 4) + 6 }) },
    browser: browser ? BROWSER[kind] : null,
    custom: true,
    orientations: mobile ? { portrait: spec(short, long), landscape: spec(long, short) } : { landscape: spec(input.width, input.height) },
    sources: [],
  };
}
