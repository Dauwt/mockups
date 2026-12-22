/**
 * The app's state in one place: cached views of every set, live events, who is
 * working and who is waiting. The API and the Next.js pages both read from it.
 */
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { commentName } from "../core/comment.ts";
import { cleanUploads } from "../core/image-store.ts";
import { refKey, type Library, type SetRef } from "../core/library.ts";
import { loadSnapshot } from "../core/ops.ts";
import type { Comment, FeedbackFile, Presentation, ResolvedRound, Theme } from "../core/schema.ts";
import { resolveRound, validateRound, type MockupSet, type Problem } from "../core/set.ts";
import { commentQuery, contentOrigin, coverUrl, paths } from "../core/urls.ts";
import { buildSetView, pageOk, readRawRound, summarize, type ActivityItem, type Cover, type OpenRound, type Pictures as PicturesByTheme, type ProjectView, type SetView } from "../core/views.ts";
import { loadSettings, type ServerInfo } from "./config.ts";
import { buildInbox, type Inbox } from "./inbox.ts";
import { notify } from "./notify.ts";
import { Pictures, type PictureOf } from "./pictures.ts";
import { Presence, type Agent, type AgentInfo } from "./presence.ts";
import { LibraryWatcher } from "./watcher.ts";

export type HubEvent =
  /** Something in a set changed. `data` is true when lists or details may differ, false for mockup files only. */
  | { type: "set"; key: string; data: boolean; paths: string[] }
  /** Sets or projects were added, removed, renamed or archived. */
  | { type: "library" }
  | { type: "presented"; key: string; title: string; url: string }
  /** Pictures of mockups that pages were waiting for. */
  | { type: "pictures"; ids: string[] }
  /** An agent started or stopped working or waiting. */
  | { type: "agents"; key: string };

export interface Waiter {
  key: string;
  page: string;
  round: string;
  version: number;
  since: string;
  agent: Agent | null;
}

export interface Overview {
  projects: ProjectView[];
  awaiting: OpenRound[];
  unhandled: OpenRound[];
  activity: ActivityItem[];
  /** The agent last seen working in each set. */
  agents: Record<string, AgentInfo>;
}

export type RoundData =
  | { kind: "ready"; round: ResolvedRound; problems: Problem[]; feedback: FeedbackFile }
  | { kind: "preparing"; title: string }
  | { kind: "error"; message: string; details: string[] };

export interface SearchItem {
  kind: "project" | "set" | "page" | "round" | "variation" | "state";
  title: string;
  context: string;
  url: string;
}

export interface DecisionEntry {
  round: string;
  roundTitle: string;
  version: number;
  answeredAt: string | null;
  /** Label of the variation approved in this version. */
  approved: string | null;
  decisions: string[];
  verdicts: { label: string; verdict?: "like" | "mixed" | "no" | undefined; keep?: string | undefined; keepImages?: string[] | undefined; note?: string | undefined; noteImages?: string[] | undefined }[];
  answers: { question: string; answer: string; images: string[] }[];
  notes: string | null;
  notesImages: string[];
  comments: (Pick<Comment, "number" | "text" | "images"> & { /** The element, the variation, the state and the device. */ name: string; where: string; query: string })[];
}
export interface DecisionPage {
  page: string;
  title: string;
  entries: DecisionEntry[];
}

export class Hub {
  readonly library: Library;
  readonly events = new EventEmitter<{ event: [HubEvent] }>();
  /** Set once the server listens. */
  info!: ServerInfo;
  private readonly views = new Map<string, Promise<SetView>>();
  private readonly presence = new Presence((key) => this.emit({ type: "agents", key }));
  private readonly waiters = new Map<string, Waiter>();
  private readonly watcher: LibraryWatcher;
  readonly pictures: Pictures;

  constructor(library: Library) {
    this.library = library;
    this.events.setMaxListeners(0);
    this.watcher = new LibraryWatcher(library.root, (changed) => this.onFiles(changed));
    this.pictures = new Pictures(library, (ids) => this.emit({ type: "pictures", ids }));
  }

  start() {
    void this.cleanUp();
    this.pictures.start().catch((err) => console.error("Couldn't read the pictures:", err));
    return this.watcher.start();
  }
  /** Forgotten uploads of every set. Failing to tidy up is no reason not to start. */
  private async cleanUp() {
    try {
      for (const { id, sets } of await this.library.projects()) for (const set of sets) await cleanUploads(await this.library.open({ project: id, set }));
    } catch (err) {
      console.error("Couldn't clean up old uploads:", err);
    }
  }
  close() {
    this.watcher.close();
    this.pictures.close();
    this.presence.close();
  }
  emit(event: HubEvent) {
    this.events.emit("event", event);
  }

  // Changes -----------------------------------------------------------------

  private onFiles(changed: string[]) {
    const bySet = new Map<string, string[]>();
    let library = false;
    for (const path of changed) {
      const [project, set, ...rest] = path.split("/");
      if (!project || !set || set === "project.json" || rest.length === 0) {
        library = true;
        continue;
      }
      const key = `${project}/${set}`;
      bySet.set(key, [...(bySet.get(key) ?? []), rest.join("/")]);
    }
    for (const [key, files] of bySet) {
      this.pictures.changed(key);
      const data = files.some((f) => f.endsWith(".json") || f.endsWith(".md") || f === "shared/tokens.css");
      if (data) this.views.delete(key);
      // The app itself writes JSON, for the user too. Mockups are only written by agents.
      if (files.some((f) => !f.endsWith(".json"))) this.presence.wrote(key);
      this.emit({ type: "set", key, data, paths: files });
    }
    if (library) this.libraryChanged();
  }

  libraryChanged() {
    this.views.clear();
    this.pictures.changed();
    this.emit({ type: "library" });
  }

  /** After an operation changed a set's data. */
  changed(ref: SetRef) {
    const key = refKey(ref);
    this.views.delete(key);
    this.emit({ type: "set", key, data: true, paths: [] });
  }

  async presented(open: OpenRound) {
    const url = this.url(paths.target(open.ref, open.page, open.round));
    const title = `${open.pageTitle} · ${open.roundTitle} v${open.version}`;
    this.emit({ type: "presented", key: refKey(open.ref), title, url });
    if ((await loadSettings(this.library)).notifications && process.env.MOCKUPS_NOTIFY !== "0") notify("Ready for your review", `${title}\n${open.setName}`, url);
  }

  url(path: string): string {
    return new URL(path, this.info.url).href;
  }

  // Agents ------------------------------------------------------------------

  seen(ref: SetRef, agent: Agent) {
    this.presence.seen(refKey(ref), agent);
  }

  /** Agents at work, without those that only wait for an answer. */
  private working() {
    const waits = (key: string, root: string | null) => [...this.waiters.values()].some((w) => w.key === key && w.agent?.root === root);
    return this.presence.working().filter((a) => !waits(a.key, a.root));
  }

  waiting(key?: string): Waiter[] {
    const all = [...this.waiters.values()];
    return key ? all.filter((w) => w.key === key) : all;
  }

  /**
   * Resolves when the version's revision passes `after`, or with null after
   * `ms`. Then callers poll again, so the waiter stays listed for a moment; once it has the answer it isn't waiting.
   */
  async waitForFeedback(target: Omit<Waiter, "since">, after: number, ms: number, load: () => Promise<Presentation>, signal: AbortSignal): Promise<Presentation | null> {
    const id = `${target.key}/${target.page}/${target.round}/${target.version}`;
    const waiter: Waiter = { ...target, since: this.waiters.get(id)?.since ?? new Date().toISOString() };
    const isNew = !this.waiters.has(id);
    this.waiters.set(id, waiter);
    if (isNew) this.emit({ type: "agents", key: target.key });
    let polls = false;
    try {
      const answer = await new Promise<Presentation | null>((resolve, reject) => {
        const finish = (fn: () => void) => {
          clearTimeout(timer);
          this.events.off("event", onEvent);
          fn();
        };
        const check = () =>
          load().then(
            (p) => p.revision > after && finish(() => resolve(p)),
            (err: Error) => finish(() => reject(err)),
          );
        const onEvent = (e: HubEvent) => {
          if (e.type === "library" || (e.type === "set" && e.key === target.key && e.data)) void check();
        };
        const timer = setTimeout(() => finish(() => resolve(null)), ms);
        signal.addEventListener("abort", () => finish(() => resolve(null)), { once: true });
        this.events.on("event", onEvent);
        void check();
      });
      polls = answer === null && !signal.aborted;
      return answer;
    } finally {
      const forget = () => {
        if (this.waiters.get(id) !== waiter) return;
        this.waiters.delete(id);
        this.emit({ type: "agents", key: target.key });
      };
      if (polls) setTimeout(forget, 4000).unref();
      else forget();
    }
  }

  // Reading -----------------------------------------------------------------

  async view(ref: SetRef): Promise<SetView> {
    const key = refKey(ref);
    const cached = this.views.get(key);
    if (cached) return cached;
    const promise = this.library.open(ref).then(async (set) => buildSetView(set, ref, await this.library.meta(ref)));
    this.views.set(key, promise);
    promise.catch(() => this.views.get(key) === promise && this.views.delete(key));
    return promise;
  }

  async overview(): Promise<Overview> {
    const views: SetView[] = [];
    const projects = await Promise.all(
      (await this.library.projects()).map(async ({ sets, ...project }): Promise<ProjectView> => ({
        ...project,
        sets: (
          await Promise.all(
            sets.map(async (set) => {
              const ref = { project: project.id, set };
              try {
                const view = await this.view(ref);
                views.push(view);
                return summarize(view);
              } catch (err) {
                const meta = await this.library.meta(ref).catch(() => ({ schema: 1 as const, createdAt: new Date(0).toISOString() }));
                return { ref, meta, lastActivity: meta.createdAt, cover: null, name: set, pages: 0, approved: 0, implemented: 0, awaiting: 0, error: (err as Error).message };
              }
            }),
          )
        ).sort((a, b) => (a.lastActivity < b.lastActivity ? 1 : -1)),
      })),
    );
    const active = views.filter((v) => !v.meta.archivedAt);
    const newest = <T extends { at: string }>(items: T[]) => items.sort((a, b) => (a.at < b.at ? 1 : -1));
    return {
      projects,
      awaiting: newest(active.flatMap((v) => v.awaiting)),
      unhandled: newest(active.flatMap((v) => v.unhandled)),
      activity: newest(active.flatMap((v) => v.activity.slice(0, 30))).slice(0, 30),
      agents: Object.fromEntries(this.working().reverse().map(({ key, ...agent }) => [key, agent])),
    };
  }

  async inbox(): Promise<Inbox & { notifications: boolean }> {
    const [{ projects, awaiting, unhandled }, { notifications }] = await Promise.all([this.overview(), loadSettings(this.library)]);
    return { ...buildInbox({ projects, awaiting, unhandled, waiters: this.waiting(), working: this.working() }), notifications };
  }

  /** Adds the pictures of covers that are about to be shown, one per theme. */
  async pictured<T extends object>(ref: SetRef, items: T[]): Promise<T[]> {
    return Promise.all(
      items.map(async (item) => {
        const { cover } = item as { cover?: Cover | null };
        if (!cover) return item;
        const { page, round, version, viewport } = cover;
        const box = viewport.width / viewport.height > 1.15 ? { width: 800, height: 500 } : { width: 0, height: 520 };
        const pictures = await this.picturesOf(cover.themes, (theme) => ({ ref, page, round, version, url: coverUrl(this.origin(ref), ref, cover, theme), viewport, box }));
        return { ...item, cover: { ...cover, pictures } };
      }),
    );
  }
  async picturesOf(themes: Theme[], of: (theme: Theme) => PictureOf): Promise<PicturesByTheme> {
    const made = await Promise.all(themes.map(async (theme) => [theme, await this.pictures.of(of(theme))] as const));
    return Object.fromEntries(made.filter(([, picture]) => picture));
  }
  /** Where this computer loads the mockups of a set from. */
  origin = (ref: SetRef) => contentOrigin("localhost", this.info.contentPort, ref);

  async round(ref: SetRef, page: string, round: string, version: number | null): Promise<RoundData> {
    try {
      const set = await this.library.open(ref);
      const feedback = (await set.loadFeedback(page, round))?.value ?? { schema: 1 as const, presentations: [] };
      if (version !== null) return { kind: "ready", round: await loadSnapshot(set, page, round, version), problems: [], feedback };
      const raw = await readRawRound(set, page, round);
      if (raw.title && !raw.variations?.length) return { kind: "preparing", title: raw.title };
      const { resolved, problems } = await liveRound(set, page, round);
      return { kind: "ready", round: resolved, problems, feedback };
    } catch (err) {
      const e = err as { message: string; details?: string[] };
      return { kind: "error", message: e.message, details: e.details ?? [] };
    }
  }

  async spec(ref: SetRef): Promise<{ spec: string; tokens: string }> {
    const set = await this.library.open(ref);
    const read = (path: string) => (existsSync(path) ? readFile(path, "utf8") : "");
    return { spec: await read(join(set.dir, "SPEC.md")), tokens: await read(join(set.sharedDir, "tokens.css")) };
  }

  /** Per page, newest first: what the user said about each version and what was decided. */
  async decisionLog(ref: SetRef): Promise<DecisionPage[]> {
    const [set, view] = await Promise.all([this.library.open(ref), this.view(ref)]);
    const out: DecisionPage[] = [];
    for (const page of view.pages.filter(pageOk)) {
      const entries: DecisionEntry[] = [];
      for (const r of page.rounds) {
        const presentations = (await set.loadFeedback(page.id, r.id).catch(() => null))?.value.presentations ?? [];
        for (const p of presentations) {
          const snap = await loadSnapshot(set, page.id, r.id, p.version).catch(() => null);
          const label = (id: string) => snap?.variations.find((v) => v.id === id)?.label ?? id;
          const approval = page.approvals?.findLast((a) => a.round === r.id && a.version === p.version);
          entries.push({
            round: r.id,
            roundTitle: r.title,
            version: p.version,
            answeredAt: p.answeredAt ?? null,
            approved: approval ? label(approval.variation) : null,
            decisions: r.decisions.filter((d) => d.version === p.version).map((d) => d.text),
            verdicts: Object.entries(p.verdicts).map(([id, v]) => ({ label: label(id), ...v })),
            answers: (snap?.questions ?? []).flatMap((q) => {
              const a = p.answers[q.id];
              const answer = [...(a?.choice ?? []), ...(a?.text ? [a.text] : [])].join(" · ");
              const images = a?.images ?? [];
              return answer || images.length ? [{ question: q.text, answer, images }] : [];
            }),
            notes: p.notes ?? null,
            notesImages: p.notesImages ?? [],
            comments: (p.comments ?? []).map((c) => {
              const state = snap?.variations.find((v) => v.id === c.variation)?.states.find((s) => s.id === c.state)?.label ?? c.state;
              const query = Object.entries(snap ? commentQuery(c, snap) : { comment: String(c.number) }).filter((e): e is [string, string] => e[1] !== null);
              return { number: c.number, text: c.text, images: c.images, name: commentName(c), where: [label(c.variation), state, snap?.deviceDefinitions[c.device]?.name ?? c.device].join(" · "), query: new URLSearchParams(query).toString() };
            }),
          });
        }
      }
      if (entries.length) out.push({ page: page.id, title: page.title, entries: entries.reverse() });
    }
    return out;
  }

  /** Everything that can be jumped to, for the search palette. */
  async searchIndex(): Promise<SearchItem[]> {
    const out: SearchItem[] = [];
    for (const project of (await this.overview()).projects) {
      out.push({ kind: "project", title: project.name, context: "Project", url: paths.project(project.id) });
      for (const summary of project.sets) {
        const { ref, name } = summary;
        const where = `${project.name}${summary.meta.archivedAt ? " · archived" : ""}`;
        out.push({ kind: "set", title: name, context: where, url: paths.set(ref) });
        if (summary.error) continue;
        for (const page of (await this.view(ref)).pages) {
          if ("error" in page) continue;
          out.push({ kind: "page", title: page.title, context: name, url: paths.target(ref, page.id) });
          for (const r of page.rounds) {
            out.push({ kind: "round", title: r.title, context: `${name} › ${page.title}`, url: paths.target(ref, page.id, r.id) });
            for (const v of r.variations) {
              const to = paths.target(ref, page.id, r.id, v.id);
              out.push({ kind: "variation", title: v.label, context: `${name} › ${page.title} › ${r.title}`, url: to });
              if (v.states.length > 1) for (const s of v.states) out.push({ kind: "state", title: s.label, context: `${page.title} › ${r.title} › ${v.label}`, url: `${to}?state=${encodeURIComponent(s.id)}` });
            }
          }
        }
      }
    }
    return out;
  }
}

export async function liveRound(set: MockupSet, page: string, round: string): Promise<{ resolved: ResolvedRound; problems: Problem[] }> {
  const [{ value: manifest }, devices, { value }] = await Promise.all([set.loadManifest(), set.loadDevices(), set.loadRound(page, round)]);
  return { resolved: resolveRound(manifest, page, value, devices, null), problems: await validateRound(set, manifest, page, value, devices) };
}

