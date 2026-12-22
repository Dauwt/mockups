/**
 * Every URL the app has, in one place. Shared by the server, the CLI and the
 * browser, so this file must not import anything from Node.
 */
import { devicesFor } from "./comment.ts";
import { pageArea } from "./display.ts";
import type { SetRef } from "./library.ts";
import type { Comment, Device, DeviceSlot, Display, Orientation, ResolvedRound, Theme } from "./schema.ts";

/** Paths of the app. `/-/` marks app pages, because ids can't start with a dash. */
export const paths = {
  home: "/",
  archive: "/-/archive",
  trash: "/-/trash",
  project: (project: string) => `/${project}`,
  set: (r: SetRef) => `/${r.project}/${r.set}`,
  spec: (r: SetRef) => `/${r.project}/${r.set}/-/spec`,
  decisions: (r: SetRef) => `/${r.project}/${r.set}/-/decisions`,
  compare: (r: SetRef) => `/${r.project}/${r.set}/-/compare`,
  target: (r: SetRef, page: string, round?: string, variation?: string) => `/${[r.project, r.set, page, round, variation].filter(Boolean).join("/")}`,
  /** Where images for feedback are sent, and one of them. */
  images: (r: SetRef) => `/api/images/${r.project}/${r.set}`,
  image: (r: SetRef, name: string) => `/api/images/${r.project}/${r.set}/${name}`,
  /** A picture of a mockup. */
  picture: (id: string) => `/api/pictures/${id}.png`,
};

/** Devices to look at a round on, as in `?devices=iphone-17:portrait,ipad-10:landscape`. */
export const devicesParam = (slots: readonly DeviceSlot[]): string => slots.map((s) => `${s.device}:${s.orientation}`).join(",");

/** Reads `devices` from a link, dropping what isn't a device; `null` without any. */
export function parseDevicesParam(value: string | null | undefined): DeviceSlot[] | null {
  const slots = new Map<string, DeviceSlot>();
  for (const part of (value ?? "").split(",")) {
    const [, device, orientation] = /^([a-z0-9][a-z0-9-]*):(portrait|landscape)$/.exec(part.trim()) ?? [];
    if (device) slots.set(`${device}:${orientation}`, { device, orientation: orientation as Orientation });
  }
  return slots.size ? [...slots.values()] : null;
}

/**
 * The query that shows a comment where it was made and opens it. `shown` are the devices chosen in the link that is
 * being changed. `null` removes a parameter.
 */
export function commentQuery(c: Comment, round: Pick<ResolvedRound, "variations">, shown: DeviceSlot[] | null = null) {
  const devices = devicesFor(c, round, shown);
  return { v: c.variation, state: c.state, view: null, theme: c.theme, comment: String(c.number), ...(devices ? { devices: devicesParam(devices) } : {}) };
}

const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

/** Each set gets its own origin on this computer, so mockups can't read each other's storage. */
export const setHost = (r: SetRef) => `${r.project}--${r.set}.localhost`;

export function contentOrigin(appHostname: string, contentPort: number, ref: SetRef): string {
  const host = LOOPBACK.has(appHostname) ? setHost(ref) : appHostname;
  return `http://${host}:${contentPort}`;
}

const encode = (path: string) => path.split("/").map(encodeURIComponent).join("/");

export interface MockupFile {
  origin: string;
  ref: SetRef;
  page: string;
  round: string;
  /** `null` for the live files. */
  version: number | null;
  file: string;
}

export function fileUrl({ origin, ref, page, round, version, file }: MockupFile): string {
  const base = `${origin}/s/${ref.project}/${ref.set}`;
  const inside = `pages/${page}/${round}/${encode(file)}`;
  return version === null ? `${base}/m/${inside}` : `${base}/v/${page}/${round}/${version}/${inside}`;
}

/** The mockup on a card, in the wanted theme when it has it. */
export function coverUrl(origin: string, ref: SetRef, cover: MockupCover, theme: Theme): string {
  const url = new URL(fileUrl({ origin, ref, ...cover }));
  url.search = cover.query;
  url.searchParams.set("theme", coverTheme(cover, theme));
  url.searchParams.set("device", cover.slot.device);
  url.searchParams.set("orientation", cover.slot.orientation);
  return url.href;
}
type MockupCover = Omit<MockupFile, "origin" | "ref"> & { query: string; slot: DeviceSlot; themes: Theme[] };
export const coverTheme = ({ themes }: Pick<MockupCover, "themes">, theme: Theme): Theme => (themes.includes(theme) ? theme : (themes[0] ?? "light"));

/** A mockup with its state and the reserved parameters (§6). */
export function mockupUrl(opts: {
  origin: string;
  ref: SetRef;
  round: Pick<ResolvedRound, "page" | "id">;
  version: number | null;
  file: string;
  query: string;
  device: Device;
  orientation: Orientation;
  theme: Theme;
  /** Decides the safe areas. Pass the same value to whatever draws the frame. */
  display?: Display;
  frameId?: string;
}): string {
  const { origin, ref, round, version, file, device, orientation, theme } = opts;
  const url = new URL(fileUrl({ origin, ref, page: round.page, round: round.id, version, file }));
  for (const [k, v] of new URLSearchParams(opts.query)) url.searchParams.append(k, v);
  url.searchParams.set("theme", theme);
  url.searchParams.set("device", device.id);
  url.searchParams.set("orientation", orientation);
  const safe = pageArea(device, orientation, opts.display ?? "app")?.safeArea;
  if (safe) url.searchParams.set("safe", `${safe.top},${safe.right},${safe.bottom},${safe.left}`);
  if (opts.frameId) url.searchParams.set("mk", opts.frameId);
  return url.href;
}

/** The same mockup for "open page": no simulated safe areas, no frame id, at the state last navigated to. */
export function openUrl(src: string, liveQuery?: string): string {
  const url = new URL(src);
  url.searchParams.delete("safe");
  url.searchParams.delete("mk");
  if (liveQuery !== undefined) {
    const kept = [...url.searchParams].filter(([k]) => k === "theme" || k === "device" || k === "orientation");
    url.search = liveQuery;
    for (const [k, v] of kept) url.searchParams.set(k, v);
  }
  return url.href;
}
