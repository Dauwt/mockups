/** Read models: what the app and `mockups context` show, computed from a set's files. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { commentCount } from "./comment.ts";
import { DEFAULT_DISPLAY, pageArea } from "./display.ts";
import { exists } from "./fsutil.ts";
import { roundNames } from "./round-names.ts";
import { imageCount, imagesOf } from "./image.ts";
import type { SetRef } from "./library.ts";
import { ID_PATTERN, type Decision, type Device, type DeviceSlot, type PageManifest, type Presentation, type ProjectMeta, type SetManifest, type SetMeta, type Theme } from "./schema.ts";
import type { MockupSet } from "./set.ts";

export type VersionView = Pick<Presentation, "version" | "state" | "presentedAt" | "answeredAt" | "readAt" | "revision"> & { /** How many images and comments the feedback has. */ images?: number; comments?: number };

export interface RoundView {
  id: string;
  title: string;
  kind: "divergent" | "converged" | null;
  versions: VersionView[];
  decisions: Decision[];
  variations: { id: string; label: string; states: { id: string; label: string }[] }[];
}

export type PageOk = Omit<PageManifest, "rounds"> & { rounds: RoundView[]; /** Missing until the page has a mockup. */ cover?: Cover };
export type PageView = PageOk | { id: string; error: string };
export const pageOk = (p: PageView | undefined): p is PageOk => p !== undefined && !("error" in p);

/** A presented version waiting for the user, or an answered one waiting for an agent. */
export interface OpenRound {
  ref: SetRef;
  setName: string;
  page: string;
  pageTitle: string;
  round: string;
  roundTitle: string;
  /** The title without what it repeats of the page and the other rounds. */
  roundName: string;
  version: number;
  at: string;
  /** How many images and comments the feedback has. */
  images?: number;
  comments?: number;
  /** For an answered one: when an agent read it, null when none has, missing when it isn't known. */
  readAt?: string | null;
}

export interface ActivityItem {
  at: string;
  who: "agent" | "user";
  kind: "presented" | "answered" | "approved" | "decided";
  text: string;
  ref: SetRef;
  setName: string;
  page: string;
  pageTitle: string;
  round: string;
  version: number;
}

/** The picture of a page: the approved variation of its latest round, or else the first. A set shows its latest page. */
/** A picture of a mockup that is made in the background (server/pictures.ts). `ready` once it can be loaded. */
export interface Picture {
  id: string;
  ready: boolean;
}
export type Pictures = Partial<Record<Theme, Picture>>;

export interface Cover {
  page: string;
  round: string;
  version: number | null;
  file: string;
  query: string;
  slot: DeviceSlot;
  viewport: { width: number; height: number };
  /** The themes this mockup supports. */
  themes: Theme[];
  /** Without one, the live mockup is shown. */
  pictures?: Pictures;
}

export interface SetView {
  ref: SetRef;
  manifest: SetManifest;
  meta: SetMeta;
  pages: PageView[];
  awaiting: OpenRound[];
  unhandled: OpenRound[];
  activity: ActivityItem[];
  lastActivity: string;
  cover: Cover | null;
}

export type SetSummary = Pick<SetView, "ref" | "meta" | "lastActivity" | "cover"> & {
  name: string;
  description?: string;
  pages: number;
  approved: number;
  implemented: number;
  awaiting: number;
  error?: string;
};

export interface ProjectView extends ProjectMeta {
  sets: SetSummary[];
}

type RawRound = {
  title?: string;
  kind?: RoundView["kind"];
  devices?: DeviceSlot[];
  decisions?: Decision[];
  variations?: { id: string; label: string; file: string; states?: { id: string; label: string; query?: string; devices?: DeviceSlot[]; themes?: Theme[] }[] }[];
};

/** Reads round.json leniently: a round still being written shouldn't hide the page. */
export async function readRawRound(set: MockupSet, page: string, round: string): Promise<RawRound> {
  try {
    return JSON.parse(await readFile(set.roundPath(page, round), "utf8")) as RawRound;
  } catch {
    return {};
  }
}

export async function buildSetView(set: MockupSet, ref: SetRef, meta: SetMeta): Promise<SetView> {
  const [{ value: manifest }, devices] = await Promise.all([set.loadManifest(), set.loadDevices().catch(() => new Map<string, Device>())]);
  const pages = await Promise.all(manifest.pages.map((id) => pageView(set, id, manifest, devices)));
  const base = { ref, setName: manifest.name };
  const awaiting: OpenRound[] = [];
  const unhandled: OpenRound[] = [];
  const activity: ActivityItem[] = [];

  for (const page of pages.filter(pageOk)) {
    for (const r of page.rounds) {
      const where = { ...base, page: page.id, pageTitle: page.title, round: r.id };
      for (const v of r.versions) {
        activity.push({ ...where, at: v.presentedAt, who: "agent", kind: "presented", version: v.version, text: `presented ${page.title} · ${r.title} v${v.version}` });
        if (v.answeredAt) activity.push({ ...where, at: v.answeredAt, who: "user", kind: "answered", version: v.version, text: `sent feedback on ${page.title} · ${r.title} v${v.version}` });
      }
      for (const d of r.decisions) activity.push({ ...where, at: d.at, who: "agent", kind: "decided", version: d.version, text: `noted: ${d.text}` });
    }
    for (const a of page.approvals ?? []) {
      activity.push({ ...base, page: page.id, pageTitle: page.title, round: a.round, version: a.version, at: a.at, who: a.by, kind: "approved", text: `approved ${page.title}` });
    }

    // Only the newest version of the newest round is open; an approval given after it settles the page.
    const last = page.rounds.at(-1);
    const newest = last?.versions.at(-1);
    if (!last || !newest || page.status === "implemented") continue;
    if (page.approved && (page.approved.at >= newest.presentedAt || (page.approved.round === last.id && page.approved.version >= newest.version))) continue;
    const open: OpenRound = { ...base, page: page.id, pageTitle: page.title, round: last.id, roundTitle: last.title, roundName: roundNames(page).at(-1)!, version: newest.version, at: newest.answeredAt ?? newest.presentedAt, ...(newest.images ? { images: newest.images } : {}), ...(newest.comments ? { comments: newest.comments } : {}), ...(newest.readAt !== undefined ? { readAt: newest.readAt } : {}) };
    if (newest.state === "awaiting") awaiting.push(open);
    else if (!last.decisions.some((d) => d.version === newest.version)) unhandled.push(open);
  }
  activity.sort((a, b) => (a.at < b.at ? 1 : -1));
  const ok = pages.filter(pageOk);
  const recent = activity.find((a) => a.kind === "presented");
  return {
    ref,
    manifest,
    meta,
    pages,
    awaiting,
    unhandled,
    activity,
    // An import is not work, so it only counts when there is nothing else.
    lastActivity: activity[0]?.at ?? meta.createdAt,
    cover: ok.find((p) => p.id === recent?.page)?.cover ?? ok.find((p) => p.cover)?.cover ?? null,
  };
}

async function pageView(set: MockupSet, id: string, manifest: SetManifest, devices: Map<string, Device>): Promise<PageView> {
  try {
    const { value: page } = await set.loadPage(id);
    const raws: RawRound[] = [];
    const rounds = await Promise.all(
      page.rounds.map(async (r, i): Promise<RoundView> => {
        const [raw, feedback] = await Promise.all([readRawRound(set, id, r), set.loadFeedback(id, r).catch(() => null)]);
        raws[i] = raw;
        return {
          id: r,
          title: raw.title ?? r,
          kind: raw.kind ?? null,
          decisions: raw.decisions ?? [],
          versions: (feedback?.value.presentations ?? []).map((p) => {
            const { version, state, presentedAt, answeredAt, readAt, revision } = p;
            const images = imagesOf(p).length;
            return { version, state, presentedAt, revision, ...(answeredAt ? { answeredAt } : {}), ...(readAt !== undefined ? { readAt } : {}), ...(images ? { images } : {}), ...(p.comments?.length ? { comments: p.comments.length } : {}) };
          }),
          variations: (raw.variations ?? []).map((v) => ({ id: v.id, label: v.label, states: (v.states ?? []).map((s) => ({ id: s.id, label: s.label })) })),
        };
      }),
    );
    const at = rounds.findLastIndex((r) => r.variations.length);
    const picture = at < 0 ? null : await cover(set, manifest, devices, page, rounds[at]!, raws[at]!);
    return { ...page, rounds, ...(picture ? { cover: picture } : {}) };
  } catch (err) {
    return { id, error: (err as Error).message };
  }
}

async function cover(set: MockupSet, manifest: SetManifest, devices: Map<string, Device>, page: PageManifest, round: RoundView, raw: RawRound): Promise<Cover | null> {
  const approved = page.approved?.round === round.id ? page.approved : null;
  const version = approved?.version ?? round.versions.at(-1)?.version ?? null;
  const base = version === null ? set.dir : set.snapshotDir(page.id, round.id, version);
  const variations = raw.variations ?? [];
  for (const v of [...variations.filter((v) => v.id === approved?.variation), ...variations]) {
    const state = v.states?.[0];
    const slot = (state?.devices ?? raw.devices ?? manifest.devices)[0];
    const device = slot && devices.get(slot.device);
    const area = device && pageArea(device, slot.orientation, manifest.display ?? DEFAULT_DISPLAY);
    if (!area || !(await exists(join(base, "pages", page.id, round.id, v.file)))) continue;
    const viewport = { width: area.page.width, height: area.page.height };
    const themes = manifest.themes.filter((t) => state?.themes?.includes(t) ?? true);
    return { page: page.id, round: round.id, version, file: v.file, query: state?.query ?? "", slot, viewport, themes };
  }
  return null;
}

export function summarize(v: SetView): SetSummary {
  const pages = v.pages.filter(pageOk);
  return {
    ref: v.ref,
    meta: v.meta,
    lastActivity: v.lastActivity,
    cover: v.cover,
    name: v.manifest.name,
    ...(v.manifest.description ? { description: v.manifest.description } : {}),
    pages: v.pages.length,
    approved: pages.filter((p) => p.status === "approved" || p.status === "implemented").length,
    implemented: pages.filter((p) => p.status === "implemented").length,
    awaiting: v.awaiting.length,
  };
}

/** "2 comments and 1 image", or nothing. */
export const attachments = ({ comments, images }: { comments?: number; images?: number }) => [...(comments ? [commentCount(comments)] : []), ...(images ? [imageCount(images)] : [])].join(" and ");

/** Everything an agent needs to continue a set it has never seen (`mockups context`). */
export function contextMarkdown(v: SetView, dir: string, url: string): string {
  const key = `${v.ref.project}/${v.ref.set}`;
  const lines = [`# ${v.manifest.name} (${key})`, ""];
  if (v.manifest.description) lines.push(v.manifest.description, "");
  lines.push(`- Files: ${dir}`, `- App: ${url}`, `- Spec: ${join(dir, "SPEC.md")} · tokens: ${join(dir, "shared", "tokens.css")}`);
  lines.push(`- Devices: ${v.manifest.devices.map((d) => `${d.device}:${d.orientation}`).join(", ")} · themes: ${v.manifest.themes.join(", ")} · shown in ${(v.manifest.display ?? DEFAULT_DISPLAY) === "browser" ? "a browser" : "the full screen (app)"}`);
  if (v.manifest.language) lines.push(`- UI language: ${v.manifest.language}`);
  if (v.meta.archivedAt) lines.push("- Archived: run `mockups unarchive` before continuing.");
  lines.push("", "## Pages", "");
  if (!v.pages.length) lines.push("None yet.");
  for (const p of v.pages) {
    if (!pageOk(p)) {
      lines.push(`- **${p.id}**: broken: ${p.error}`);
      continue;
    }
    const last = p.rounds.at(-1);
    const version = last?.versions.at(-1);
    const state = !last ? "no rounds" : `latest ${last.id} "${last.title}"${version ? ` v${version.version} (${version.state}${attachments(version) && `, ${attachments(version)}`})` : " (not presented)"}`;
    lines.push(`- **${p.title}** (\`${p.id}\`, ${p.phase}): ${p.status}; ${state}`);
    if (p.approved) lines.push(`  - Approved: ${p.id}/${p.approved.round}/${p.approved.variation} v${p.approved.version}`);
  }
  const decisions = v.pages.filter(pageOk).flatMap((p) => p.rounds.flatMap((r) => r.decisions.map((d) => ({ ...d, where: `${p.id}/${r.id} v${d.version}` }))));
  decisions.sort((a, b) => (a.at < b.at ? 1 : -1));
  if (decisions.length) lines.push("", "## Recent decisions", "", ...decisions.slice(0, 15).map((d) => `- ${d.where}: ${d.text}`));
  lines.push("", "## Next", "");
  const next = [
    ...v.unhandled.map((o) => `- The user answered ${o.page}/${o.round} v${o.version}${attachments(o) && ` with ${attachments(o)}`}: read it with \`mockups feedback ${o.page}/${o.round}\`, then \`mockups log\` what was decided.`),
    ...v.awaiting.map((o) => `- ${o.page}/${o.round} v${o.version} is waiting for the user: \`mockups wait ${o.page}/${o.round}\`.`),
    ...v.pages
      .filter(pageOk)
      .filter((p) => p.status === "approved")
      .map((p) => `- ${p.id} is approved and not implemented yet.`),
  ];
  lines.push(...(next.length ? next : ["- Nothing is open. Ask the user what to design next."]), "");
  return lines.join("\n");
}

export const isId = (s: string | undefined): s is string => s !== undefined && ID_PATTERN.test(s);
