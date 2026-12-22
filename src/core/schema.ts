/**
 * Zod schemas for every file in the contract (docs/CONTRACT.md §3–§8).
 * Types are inferred from the schemas so the two never drift.
 */
import { z } from "zod";
import { A11Y_CHECKS } from "./a11y.ts";
import { COMMENT_LIMITS, TAG, UNPRINTABLE } from "./comment.ts";
import { IMAGE_NAME } from "./image.ts";

export const ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
export const id = z.string().regex(ID_PATTERN, "must be lowercase kebab-case: [a-z0-9][a-z0-9-]*");

export const THEMES = ["light", "dark"] as const;
export const theme = z.enum(THEMES);
export type Theme = z.infer<typeof theme>;

export const orientation = z.enum(["portrait", "landscape"]);
export type Orientation = z.infer<typeof orientation>;

/** How a page is shown on a device (§8): in a browser tab, or on the full screen as an installed app. */
export const DISPLAYS = ["browser", "app"] as const;
export const display = z.enum(DISPLAYS);
export type Display = z.infer<typeof display>;

export const STATUSES = ["exploring", "converging", "approved", "implemented"] as const;
export const pageStatus = z.enum(STATUSES);
export type PageStatus = z.infer<typeof pageStatus>;

/** Query-string names the viewer owns (§6). */
export const RESERVED_PARAMS = ["theme", "device", "orientation", "safe", "mk"] as const;
export function isReservedParam(name: string): boolean {
  return (RESERVED_PARAMS as readonly string[]).includes(name) || name.startsWith("mk-");
}

const isoDate = z.string().datetime({ offset: true });

export const deviceSlot = z.strictObject({
  device: id,
  orientation,
  label: z.string().min(1).optional(),
});
export type DeviceSlot = z.infer<typeof deviceSlot>;

/** What `mockups a11y` leaves out for a set (§9). */
export const a11yOptions = z.strictObject({ skip: z.array(z.enum(A11Y_CHECKS)) });

// §3
export const setManifest = z.strictObject({
  schema: z.literal(1),
  name: z.string().min(1),
  description: z.string().optional(),
  language: z.string().min(2).optional(),
  devices: z.array(deviceSlot).min(1),
  themes: z.array(theme).min(1).default(["light", "dark"]),
  defaultTheme: theme.optional(),
  display: display.optional(),
  a11y: a11yOptions.optional(),
  pages: z.array(id),
});
export type SetManifest = z.infer<typeof setManifest>;

/** Tool-owned details of a set in the library: `.mockups/set.json` (§3). */
export const setMeta = z.strictObject({
  schema: z.literal(1),
  createdAt: isoDate,
  archivedAt: isoDate.optional(),
  /** Folder the set was imported from. */
  importedFrom: z.string().optional(),
});
export type SetMeta = z.infer<typeof setMeta>;

/** A codebase in the library: `<project>/project.json` (§3). */
export const projectMeta = z.strictObject({
  schema: z.literal(1),
  id,
  name: z.string().min(1),
  /** Identities of the repo: `git:<host>/<path>` or `path:<folder>`. */
  repos: z.array(z.string()),
  createdAt: isoDate,
});
export type ProjectMeta = z.infer<typeof projectMeta>;

/** What is in the trash: `trash/<id>/entry.json`. */
export const trashEntry = z.strictObject({
  schema: z.literal(1),
  id: z.string(),
  project: id,
  projectName: z.string(),
  set: id,
  name: z.string(),
  deletedAt: isoDate,
});
export type TrashEntry = z.infer<typeof trashEntry>;

// §4
export const approval = z.strictObject({
  round: id,
  variation: id,
  version: z.number().int().positive(),
  state: id.optional(),
  by: z.enum(["user", "agent"]),
  at: isoDate,
});
export type Approval = z.infer<typeof approval>;

export const pageManifest = z.strictObject({
  schema: z.literal(1),
  id,
  title: z.string().min(1),
  phase: z.enum(["language", "pages"]),
  status: pageStatus,
  summary: z.string().optional(),
  rounds: z.array(id),
  approved: approval.optional(),
  approvals: z.array(approval).optional(),
});
export type PageManifest = z.infer<typeof pageManifest>;

// §5
const query = z
  .string()
  .refine((q) => !q.startsWith("?"), "must not start with '?'")
  .refine(
    (q) => ![...new URLSearchParams(q).keys()].some(isReservedParam),
    "uses a reserved parameter (theme, device, orientation, safe, mk, mk-*)",
  );

export const state = z.strictObject({
  id,
  label: z.string().min(1),
  query: query.optional(),
  note: z.string().optional(),
  devices: z.array(deviceSlot).min(1).optional(),
  themes: z.array(theme).min(1).optional(),
});
export type State = z.infer<typeof state>;

export const variation = z.strictObject({
  id,
  label: z.string().min(1),
  file: z.string().min(1),
  reference: z.string().optional(),
  lead: z.string().min(1),
  tests: z.array(z.string()).optional(),
  invented: z.string().optional(),
  states: z.array(state).min(1).optional(),
});
export type Variation = z.infer<typeof variation>;

export const question = z
  .strictObject({
    id,
    text: z.string().min(1),
    kind: z.enum(["choice", "multi", "text"]),
    options: z.array(z.string().min(1)).min(1).optional(),
    about: z.array(id).optional(),
  })
  .refine((q) => q.kind === "text" || q.options, { message: "choice and multi questions need options", path: ["options"] });
export type Question = z.infer<typeof question>;

export const decision = z.strictObject({
  at: isoDate,
  version: z.number().int().positive(),
  text: z.string().min(1),
});
export type Decision = z.infer<typeof decision>;

export const roundManifest = z.strictObject({
  schema: z.literal(1),
  id,
  title: z.string().min(1),
  kind: z.enum(["divergent", "converged"]),
  brief: z.string(),
  devices: z.array(deviceSlot).min(1).optional(),
  variations: z.array(variation).min(1),
  questions: z.array(question),
  decisions: z.array(decision).optional(),
});
export type RoundManifest = z.infer<typeof roundManifest>;

// §7
/** Images added to one text field. */
const images = z.array(z.string().regex(IMAGE_NAME, "isn't the name of an uploaded image")).optional();

export const verdict = z.strictObject({
  verdict: z.enum(["like", "mixed", "no"]).optional(),
  keep: z.string().optional(),
  keepImages: images,
  note: z.string().optional(),
  noteImages: images,
});

export const answer = z.strictObject({
  choice: z.array(z.string()).optional(),
  text: z.string().optional(),
  images,
});

/** Text that came from a page: bounded, and nothing that could break out of the line it is quoted on. */
const quoted = (most: number) => z.string().max(most).refine((s) => !UNPRINTABLE.test(s), "has control characters");
const px = z.number().min(-COMMENT_LIMITS.px).max(COMMENT_LIMITS.px);
const extent = z.number().min(0).max(COMMENT_LIMITS.px);
const point = z.strictObject({ x: px, y: px });
const box = z.strictObject({ x: px, y: px, width: extent, height: extent });

/** The element a comment is about. All of it is page content. */
export const commentElement = z.strictObject({
  selector: quoted(COMMENT_LIMITS.selector).min(1),
  /** Selectors of the shadow hosts around it, outermost first. */
  hosts: z.array(quoted(COMMENT_LIMITS.selector).min(1)).min(1).max(COMMENT_LIMITS.hosts).optional(),
  tag: z.string().max(COMMENT_LIMITS.tag).regex(TAG),
  html: quoted(COMMENT_LIMITS.html),
  role: quoted(COMMENT_LIMITS.short).optional(),
  label: quoted(COMMENT_LIMITS.short).optional(),
  text: quoted(COMMENT_LIMITS.text).optional(),
  heading: quoted(COMMENT_LIMITS.short).optional(),
  inside: quoted(COMMENT_LIMITS.text).optional(),
});
export type CommentElement = z.infer<typeof commentElement>;

export const comment = z.strictObject({
  id: z.string().regex(/^[a-z0-9]{8,32}$/),
  number: z.number().int().positive().max(COMMENT_LIMITS.number),
  text: z.string().optional(),
  images,
  variation: id,
  state: id,
  query: quoted(COMMENT_LIMITS.query).and(query),
  hash: quoted(COMMENT_LIMITS.short).startsWith("#").optional(),
  file: quoted(500).regex(/^(?!.*\/\.\.?\/)pages\/[^\\]+\.html?$/i, "must be an HTML page of the round"),
  device: id,
  orientation,
  display,
  theme,
  viewport: z.strictObject({ width: extent, height: extent }),
  scroll: point,
  point,
  box,
  area: box.optional(),
  element: commentElement,
});
export type Comment = z.infer<typeof comment>;

const comments = z
  .array(comment)
  .max(COMMENT_LIMITS.count, `there can be at most ${COMMENT_LIMITS.count} comments`)
  .refine((all) => new Set(all.map((c) => c.number)).size === all.length && new Set(all.map((c) => c.id)).size === all.length, "two comments have the same number")
  .optional();
const lastComment = z.number().int().positive().max(COMMENT_LIMITS.number).optional();

export const presentation = z.strictObject({
  version: z.number().int().positive(),
  presentedAt: isoDate,
  state: z.enum(["awaiting", "answered"]),
  revision: z.number().int().nonnegative(),
  answeredAt: isoDate.optional(),
  /** When an agent read the latest answer; null until then. Answers from before this was recorded have none. */
  readAt: isoDate.nullable().optional(),
  verdicts: z.record(z.string(), verdict),
  answers: z.record(z.string(), answer),
  notes: z.string().optional(),
  notesImages: images,
  comments,
  /** The highest number given so far. */
  lastComment,
});
export type Presentation = z.infer<typeof presentation>;

export const feedbackFile = z.strictObject({
  schema: z.literal(1),
  presentations: z.array(presentation),
});
export type FeedbackFile = z.infer<typeof feedbackFile>;

/** What the app sends when the user submits feedback (§7). */
export const feedbackSubmission = z.strictObject({
  version: z.number().int().positive(),
  revision: z.number().int().nonnegative(),
  verdicts: z.record(z.string(), verdict),
  answers: z.record(z.string(), answer),
  notes: z.string().optional(),
  notesImages: images,
  comments,
  /** The highest number given so far. */
  lastComment,
});
export type FeedbackSubmission = z.infer<typeof feedbackSubmission>;

// §8
const edge = z.enum(["top", "right", "bottom", "left"]);
const length = z.number().nonnegative();
const insets = z.strictObject({ top: length, right: length, bottom: length, left: length });
export type Insets = z.infer<typeof insets>;

export const cutout = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("none") }),
  z.strictObject({ type: z.literal("notch"), edge, width: length, depth: length }),
  z.strictObject({ type: z.literal("island"), edge, width: length, height: length, inset: length }),
  z.strictObject({
    type: z.literal("punch-hole"),
    edge,
    diameter: length,
    inset: length,
    offset: z.union([z.literal("center"), z.number()]),
  }),
]);

/** Heights a browser takes from the screen, from the top edge to the bottom one. */
export const browserBars = z.strictObject({
  /** The system's bar at the top: status bar or menu bar. */
  status: length,
  tabs: length,
  toolbar: length,
  /** The browser's bar at the bottom. */
  bottom: length,
  /** The system's bar at the bottom: gesture area or taskbar. */
  system: length,
});
export type BrowserBars = z.infer<typeof browserBars>;

export const browserId = z.enum(["safari-iphone", "safari-ipad", "chrome-android", "chrome-android-tablet", "chrome-macos", "chrome-windows", "chrome-desktop"]);
export type BrowserId = z.infer<typeof browserId>;

export const orientationSpec = z.strictObject({
  viewport: z.strictObject({ width: z.number().positive(), height: z.number().positive() }),
  safeArea: insets,
  statusBar: z.strictObject({ style: z.enum(["ios", "android", "none"]), height: length }),
  homeIndicator: z.boolean(),
  cutout,
  buttons: z.array(z.strictObject({ edge, offset: length, length })).optional(),
  browser: browserBars.optional(),
});
export type OrientationSpec = z.infer<typeof orientationSpec>;

export const device = z
  .strictObject({
    schema: z.literal(1),
    id,
    name: z.string().min(1),
    kind: z.enum(["phone", "tablet", "laptop", "desktop"]),
    platform: z.enum(["ios", "ipados", "android", "macos", "windows", "generic"]),
    dpr: z.number().positive(),
    screenRadius: length,
    bezel: z.strictObject({ width: length, color: z.string().min(1), radius: length.optional() }),
    /** Year it came out, to order lists. */
    year: z.number().int().min(1990).max(2100).optional(),
    /** The browser drawn around a page; `null` for a device that has none. */
    browser: browserId.nullable().optional(),
    /** Described by the user in the app, so it has no sources. */
    custom: z.boolean().optional(),
    orientations: z.strictObject({ portrait: orientationSpec.optional(), landscape: orientationSpec.optional() }),
    sources: z.array(z.string().url()),
    notes: z.string().optional(),
  })
  .refine((d) => d.orientations.portrait || d.orientations.landscape, {
    message: "at least one orientation is required",
    path: ["orientations"],
  });
export type Device = z.infer<typeof device>;

/** A round with every default resolved; stored as `resolved.json` in snapshots (§7). */
export interface ResolvedState extends State {
  query: string;
  devices: DeviceSlot[];
  themes: Theme[];
}
export interface ResolvedVariation extends Omit<Variation, "states"> {
  states: ResolvedState[];
}
export interface ResolvedRound extends Omit<RoundManifest, "variations" | "devices"> {
  page: string;
  version: number | null;
  devices: DeviceSlot[];
  /** Missing in snapshots from before display modes. */
  display?: Display;
  variations: ResolvedVariation[];
  deviceDefinitions: Record<string, Device>;
}

/** Turns a zod error into "path: message" lines. */
export function formatIssues(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.length ? i.path.join(".") : "(root)"}: ${i.message}`);
}
