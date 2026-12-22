/**
 * Comments pinned to a spot of a mockup (CONTRACT.md §7): their limits, what a mockup may answer about its elements, and
 * where a pin goes. The browser uses this file too, so it has no Node imports.
 */
import type { Comment, CommentElement, DeviceSlot, ResolvedRound } from "./schema.ts";

export const COMMENT_LIMITS = { count: 200, number: 9999, selector: 1000, hosts: 8, tag: 60, html: 400, short: 120, text: 200, query: 2000, px: 1_000_000 } as const;

export interface Point {
  x: number;
  y: number;
}
export interface Box extends Point {
  width: number;
  height: number;
}

export const commentCount = (n: number) => `${n} comment${n === 1 ? "" : "s"}`;

/** Control characters and the ones that reorder text have no place in what is quoted from a page. */
/** Text of a page for a terminal, on one line: without control characters it can't pass for other output. */
export const printable = (text: string, most = 500) => text.slice(0, most * 2).replace(new RegExp(UNPRINTABLE, "g"), " ").replace(/\s+/g, " ").trim().slice(0, most);
export const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;
export const TAG = /^[a-z][\w:.-]*$/i;

// What an element is called ----------------------------------------------------------

const NAMES: Record<string, string> = {
  button: "Button", link: "Link", a: "Link", img: "Image", image: "Image", picture: "Image", video: "Video", canvas: "Canvas", iframe: "Frame",
  h1: "Heading", h2: "Heading", h3: "Heading", h4: "Heading", h5: "Heading", h6: "Heading", heading: "Heading",
  input: "Field", textarea: "Field", select: "Field", textbox: "Field", combobox: "Field", searchbox: "Field", label: "Label", form: "Form",
  checkbox: "Checkbox", radio: "Option", option: "Option", switch: "Switch", slider: "Slider", tab: "Tab", tablist: "Tabs",
  menu: "Menu", menuitem: "Menu item", dialog: "Dialog", alertdialog: "Dialog", alert: "Message", status: "Message", tooltip: "Tooltip",
  ul: "List", ol: "List", list: "List", li: "List item", listitem: "List item", table: "Table", tr: "Row", row: "Row", td: "Cell", th: "Cell", cell: "Cell",
  nav: "Navigation", navigation: "Navigation", header: "Header", footer: "Footer", main: "Main area", section: "Section", article: "Section", aside: "Side area",
  p: "Text", span: "Text", b: "Text", strong: "Text", em: "Text", i: "Text", small: "Text", time: "Text", code: "Text",
  svg: "Graphic", path: "Shape", rect: "Shape", circle: "Shape", ellipse: "Shape", line: "Shape", polyline: "Shape", polygon: "Shape", g: "Shape", use: "Shape", text: "Text",
  body: "Page", html: "Page",
};
const nameOf = (key: string | undefined) => (key && Object.hasOwn(NAMES, key) ? NAMES[key] : undefined);

const shorten = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

/** "Button “Save”". The part in quotes comes from the page. */
export function elementName(e: Pick<CommentElement, "tag" | "role" | "label" | "text">, most = 40): string {
  const kind = nameOf(e.role) ?? nameOf(e.tag.toLowerCase()) ?? "Box";
  const said = kind === "Page" ? undefined : (e.label ?? e.text);
  return said ? `${kind} “${shorten(said, most)}”` : kind;
}
/** An area is known by what is in it, or else by the heading over it: the element that holds it is often a whole page. */
export function commentName({ element: e, area }: Pick<Comment, "element" | "area">, most = 40): string {
  if (!area) return elementName(e, most);
  return e.inside ? `Area with “${shorten(e.inside, most)}”` : e.heading ? `Area under “${shorten(e.heading, most)}”` : "Area";
}

// References ---------------------------------------------------------------------------

const REFERENCE = /(?<![\w&#/])#(\d{1,4})(?![\w-])/g;
/** The numbers of the comments a text mentions, in order. */
export const mentioned = (text: string | undefined): number[] => [...new Set([...(text ?? "").matchAll(REFERENCE)].map((m) => Number(m[1])))];
export const renumber = (text: string, numbers: ReadonlyMap<number, number>) => text.replace(REFERENCE, (all, n: string) => (numbers.has(Number(n)) ? `#${numbers.get(Number(n))}` : all));

/** A comment says something. An empty one is only a composer somebody left open. */
export const isEmpty = (c: Pick<Comment, "text" | "images">) => !c.text?.trim() && !c.images?.length;

// Answers from a mockup -----------------------------------------------------------------

type Data = Record<string, unknown>;
const isData = (v: unknown): v is Data => typeof v === "object" && v !== null && !Array.isArray(v);

/** Text for people: without what can't be printed, on one line, and cut. */
function prose(value: unknown, most: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.slice(0, most * 4).replace(new RegExp(UNPRINTABLE, "g"), " ").replace(/\s+/g, " ").trim();
  return shorten(text, most) || undefined;
}
/** Text for machines can't be cut: it is right or refused. */
const exact = (value: unknown, most: number): string | undefined => (typeof value === "string" && value.length <= most && !UNPRINTABLE.test(value) ? value : undefined);
const tenth = (n: number) => Math.round(n * 10) / 10;
const px = (value: unknown, least: number = -COMMENT_LIMITS.px): number | undefined => (typeof value === "number" && Number.isFinite(value) && value >= least && value <= COMMENT_LIMITS.px ? tenth(value) : undefined);
function readBox(value: unknown): Box | undefined {
  if (!isData(value)) return undefined;
  const [x, y, width, height] = [px(value.x), px(value.y), px(value.width, 0), px(value.height, 0)];
  return x === undefined || y === undefined || width === undefined || height === undefined ? undefined : { x, y, width, height };
}
function readPoint(value: unknown): Point | undefined {
  if (!isData(value)) return undefined;
  const [x, y] = [px(value.x), px(value.y)];
  return x === undefined || y === undefined ? undefined : { x, y };
}

export interface Where {
  query: string;
  hash?: string;
  /** Path of the page on the mockups' origin. */
  path: string;
}
const RESERVED = /^(?:theme|device|orientation|safe|mk|mk-.*)$/;
/** A query without the viewer's own parameters, written the same way every time. */
export function plainQuery(query: string): string {
  const out = new URLSearchParams();
  for (const [k, v] of new URLSearchParams(query)) if (!RESERVED.test(k)) out.append(k, v);
  return out.toString();
}
function readWhere(data: Data): Where | null {
  const [query, hash, path] = [exact(data.query, COMMENT_LIMITS.query), exact(data.hash, COMMENT_LIMITS.short), exact(data.path, COMMENT_LIMITS.query)];
  const plain = plainQuery(query ?? "");
  return path === undefined ? null : { query: plain.length <= COMMENT_LIMITS.query ? plain : "", path, ...(hash?.startsWith("#") && hash.length > 1 ? { hash } : {}) };
}

/** The file a mockup's address is about, in the set. */
export function fileAt(path: string): string | null {
  try {
    const inside = /\/(pages\/[^?#]+\.html?)$/i.exec(decodeURIComponent(path))?.[1];
    return inside && inside.length <= 500 && !/(?:^|\/)\.\.?(?:\/|$)|[\\\0]/.test(inside) ? inside : null;
  } catch {
    return null;
  }
}

/** What is under the pointer: enough to outline and name it. */
export interface Glimpse {
  /** In the viewport. */
  box: Box;
  element: Pick<CommentElement, "tag" | "role" | "label" | "text">;
}
export interface Found extends Glimpse, Where {
  element: CommentElement;
  scroll: Point;
}

const readTag = (value: unknown) => {
  const tag = exact(value, COMMENT_LIMITS.tag);
  return tag && TAG.test(tag) ? tag : undefined;
};
function readNames(e: Data) {
  const [role, label, text] = [prose(e.role, 40), prose(e.label, COMMENT_LIMITS.short), prose(e.text, COMMENT_LIMITS.text)];
  return { ...(role ? { role } : {}), ...(label ? { label } : {}), ...(text ? { text } : {}) };
}
export function readGlimpse(data: Data): Glimpse | null {
  const e = data.element;
  const tag = isData(e) ? readTag(e.tag) : undefined;
  const box = readBox(data.box);
  return isData(e) && tag && box ? { box, element: { tag, ...readNames(e) } } : null;
}
export function readFound(data: Data): Found | null {
  const glimpse = readGlimpse(data);
  const where = readWhere(data);
  const scroll = readPoint(data.scroll);
  if (!glimpse || !where || !scroll) return null;
  const e = data.element as Data;
  const selector = exact(e.selector, COMMENT_LIMITS.selector);
  const given = Array.isArray(e.hosts) ? e.hosts.slice(0, COMMENT_LIMITS.hosts + 1) : [];
  const hosts = given.map((h) => exact(h, COMMENT_LIMITS.selector)).filter((h) => h !== undefined);
  if (!selector || hosts.length !== given.length || hosts.length > COMMENT_LIMITS.hosts) return null;
  const [heading, inside] = [prose(e.heading, COMMENT_LIMITS.short), prose(e.inside, COMMENT_LIMITS.text)];
  return {
    box: glimpse.box,
    ...where,
    scroll,
    element: { ...glimpse.element, selector, ...(hosts.length ? { hosts } : {}), html: prose(e.html, COMMENT_LIMITS.html) ?? `<${glimpse.element.tag}>`, ...(heading ? { heading } : {}), ...(inside ? { inside } : {}) },
  };
}

/** Where a followed element is now, in the viewport. */
export interface Place {
  box: Box;
  /** The part of the viewport its containers leave visible. */
  clip: Box;
  /** Something floats over it, such as a dialog. */
  covered: boolean;
}
export interface Places extends Where {
  /** In the order they were asked for; `null` when the element isn't there. */
  places: (Place | null)[];
}
export function readPlaces(data: Data, count: number): Places | null {
  const where = readWhere(data);
  if (!where || !Array.isArray(data.places) || data.places.length !== count) return null;
  const places = data.places.map((p: unknown): Place | null => {
    if (!isData(p)) return null;
    const [box, clip] = [readBox(p.box), readBox(p.clip)];
    return box && clip ? { box, clip, covered: p.covered === true } : null;
  });
  return { ...where, places };
}

/** What the frame gets to find an element again. Nothing the user wrote. */
export interface Tracked extends Pick<CommentElement, "selector" | "tag" | "text" | "label"> {
  hosts: string[];
  /** The commented point, as parts of the element's size. */
  at: Point;
}
const part = (n: number, from: number, size: number) => (size > 0 ? Math.min(1, Math.max(0, (n - from) / size)) : 0);
const parts = (c: Pick<Comment, "point" | "box">): Point => ({ x: part(c.point.x, c.box.x, c.box.width), y: part(c.point.y, c.box.y, c.box.height) });
export function tracked(c: Comment): Tracked {
  const { selector, hosts = [], tag, text, label } = c.element;
  return { selector, hosts, tag, at: parts(c), ...(text ? { text } : {}), ...(label ? { label } : {}) };
}

// Pins ---------------------------------------------------------------------------------

/** A pin sits on the top edge of an element up to this high, and at the click in a higher one. */
const SMALL = 120;

export interface Spot {
  /** The tip of the pin, in the viewport. */
  tip: Point;
  box: Box;
  area?: Box;
  /** Scrolled out of view, this way. */
  away?: "up" | "down" | "left" | "right";
  /** Not on screen: gone, hidden or covered. */
  lost?: true;
}
const within = (n: number, from: number, size: number) => Math.min(from + size, Math.max(from, n));

/** Where a comment goes in a viewport. Without a place, it is where the comment was made. */
export function spotOf(c: Pick<Comment, "point" | "box" | "area" | "scroll">, place: Place | null): Spot {
  const seen = (b: Box): Box => ({ ...b, x: b.x - c.scroll.x, y: b.y - c.scroll.y });
  const box = place?.box ?? seen(c.box);
  const at = parts(c);
  let area: Box | undefined;
  if (c.area) {
    const [sx, sy] = [c.box.width ? box.width / c.box.width : 1, c.box.height ? box.height / c.box.height : 1];
    area = { x: box.x + (c.area.x - c.box.x) * sx, y: box.y + (c.area.y - c.box.y) * sy, width: c.area.width * sx, height: c.area.height * sy };
  }
  const point = area ? { x: area.x, y: area.y } : { x: box.x + at.x * box.width, y: box.y + at.y * box.height };
  const small = box.height <= SMALL;
  const tip = area || !small ? point : { x: point.x, y: box.y };
  const base = { box, ...(area ? { area } : {}) };
  if (!place) return { ...base, tip, lost: true };
  const { clip } = place;
  const inside = { x: within(tip.x, clip.x, clip.width), y: within(tip.y, clip.y, clip.height) };
  // Away only when nothing of what was pointed at can be seen.
  const about = area ?? (small ? box : { ...point, width: 0, height: 0 });
  const away = about.y + about.height < clip.y ? "up" : about.y > clip.y + clip.height ? "down" : about.x + about.width < clip.x ? "left" : about.x > clip.x + clip.width ? "right" : undefined;
  return { ...base, tip: inside, ...(away ? { away } : place.covered ? { lost: true as const } : {}) };
}

// Links --------------------------------------------------------------------------------

/** The devices of a link that shows a comment, or `null` when the ones shown already have it. */
export function devicesFor(c: Pick<Comment, "device" | "orientation" | "variation" | "state">, round: Pick<ResolvedRound, "variations">, shown: readonly DeviceSlot[] | null): DeviceSlot[] | null {
  const slots = shown ?? round.variations.find((v) => v.id === c.variation)?.states.find((s) => s.id === c.state)?.devices ?? [];
  return slots.some((s) => s.device === c.device && s.orientation === c.orientation) ? null : [...slots, { device: c.device, orientation: c.orientation }];
}
