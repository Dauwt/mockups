/**
 * Every operation of the app (CONTRACT.md §10), called with
 * `POST /api/rpc/<name>` by both the CLI and the UI. Inputs are validated here;
 * `Rpc` gives both callers the input and output types.
 */
import { resolve } from "node:path";
import { z } from "zod";
import { notFoundError, usageError } from "../core/errors.ts";
import { refKey, type SetRef } from "../core/library.ts";
import * as ops from "../core/ops.ts";
import { a11yOptions, deviceSlot, display, id, question, variation, type Comment, type Presentation, type ResolvedRound } from "../core/schema.ts";
import { MockupSet, validateSet } from "../core/set.ts";
import { slug } from "../core/slug.ts";
import { commentQuery, paths } from "../core/urls.ts";
import { contextMarkdown, pageOk } from "../core/views.ts";
import { loadSettings, saveSettings } from "./config.ts";
import { liveRound, type Hub } from "./hub.ts";
import type { Agent } from "./presence.ts";

/**
 * - `read`: anyone who can open the app
 * - `write`: needs the token
 * - `local`: needs the token and must come from this computer, because it takes paths on its disk
 */
export type Access = "read" | "write" | "local";

interface Op<S extends z.ZodType, R> {
  access: Access;
  input: S;
  /** `agent` is the one asking, when it is an agent and not the app's own pages. */
  run: (hub: Hub, input: z.output<S>, signal: AbortSignal, agent: Agent | null) => Promise<R>;
}
const op = <S extends z.ZodType, R>(access: Access, input: S, run: Op<S, R>["run"]): Op<S, R> => ({ access, input, run });

const ref = z.strictObject({ project: id, set: id });
const inRound = { ref, page: id, round: id };
const version = z.number().int().positive();
const workspace = z.strictObject({ cwd: z.string(), root: z.string(), repos: z.array(z.string()).min(1), name: z.string(), branch: z.string().nullable() });
const none = z.strictObject({});

const describe = async (hub: Hub, r: SetRef) => {
  const set = await hub.library.open(r);
  const name = await set.loadManifest().then((m) => m.value.name, () => r.set);
  return { ref: r, name, dir: set.dir, url: hub.url(paths.set(r)) };
};

/** Runs a change on a set, then tells everyone. */
const change = async <T>(hub: Hub, r: SetRef, fn: (set: MockupSet) => Promise<T>): Promise<T> => {
  const result = await fn(await hub.library.open(r));
  hub.changed(r);
  return result;
};

function commentUrl(hub: Hub, r: SetRef, round: ResolvedRound, version: number, comment: Comment): string {
  const url = new URL(hub.url(paths.target(r, round.page, round.id)));
  url.searchParams.set("version", String(version));
  for (const [k, v] of Object.entries(commentQuery(comment, round))) if (v !== null) url.searchParams.set(k, v);
  return url.href;
}

/** What an agent gets as feedback. Getting it is what makes the answer read. */
const giveFeedback = async (hub: Hub, r: SetRef, page: string, round: string, presentation: Presentation, agent: Agent | null) => {
  const set = await hub.library.open(r);
  const given = await ops.agentFeedback(set, page, round, presentation);
  const [snapshot, markdown] = await Promise.all([ops.loadSnapshot(set, page, round, presentation.version), ops.feedbackMarkdown(set, page, round, presentation, given)]);
  if (agent) {
    // Only a note for the inbox: a busy lock or a full disk must not keep the answer from the agent.
    const noted = ops.markRead(set, page, round, presentation).then((is) => is && hub.changed(r), (err: Error) => console.error(`Couldn't note that ${page}/${round} was read: ${err.message}`));
    await Promise.race([noted, new Promise((done) => setTimeout(done, 1000))]);
  }
  const comments = given.comments?.map((c) => ({ ...c, url: commentUrl(hub, r, snapshot, presentation.version, c) }));
  return { presentation: { ...given, ...(comments ? { comments } : {}) }, markdown };
};

const targetProject = async (hub: Hub, input: { project?: string | undefined; workspace: z.output<typeof workspace> }) =>
  input.project ? hub.library.project(input.project) : hub.library.ensureProject(input.workspace);

export const rpc = {
  // App ---------------------------------------------------------------------
  "app.status": op("read", none, async (hub) => {
    const { token: _token, ...info } = hub.info;
    return { ...info, settings: await loadSettings(hub.library), waiting: hub.waiting() };
  }),
  "app.settings": op("write", z.strictObject({ notifications: z.boolean() }), (hub, input) => saveSettings(hub.library, input)),
  /** For the app's inbox. `inbox` below is the agents' view of the same rounds. */
  "app.inbox": op("read", none, (hub) => hub.inbox()),
  overview: op("read", none, (hub) => hub.overview()),
  search: op("read", none, (hub) => hub.searchIndex()),

  // Library -----------------------------------------------------------------
  "library.resolve": op("local", z.strictObject({ workspace, set: z.string().optional() }), async (hub, input) => describe(hub, await hub.library.resolve(input.workspace, input.set))),
  "library.use": op("local", z.strictObject({ workspace, set: z.string() }), async (hub, input) => {
    const r = await hub.library.resolve(input.workspace, input.set);
    await hub.library.bind(input.workspace.root, r);
    return describe(hub, r);
  }),
  "library.project": op("local", z.strictObject({ workspace }), (hub, input) => hub.library.projectOf(input.workspace)),
  "library.create": op(
    "local",
    z.strictObject({
      workspace,
      project: id.optional(),
      set: id.optional(),
      name: z.string().min(1),
      description: z.string().optional(),
      language: z.string().optional(),
      devices: z.array(deviceSlot).min(1),
      display: display.optional(),
    }),
    async (hub, input) => {
      const project = await targetProject(hub, input);
      const r = { project: project.id, set: input.set ?? slug(input.name) };
      const { name, devices, description, language, display: shown } = input;
      const set = await hub.library.createSet(r, { name, devices, ...(description ? { description } : {}), ...(language ? { language } : {}), ...(shown ? { display: shown } : {}) });
      await hub.library.bind(input.workspace.root, r);
      hub.libraryChanged();
      const known = await set.loadDevices();
      return { ...(await describe(hub, r)), unknownDevices: devices.filter((d) => !known.has(d.device)).map((d) => d.device) };
    },
  ),
  "library.import": op("local", z.strictObject({ workspace, source: z.string(), project: id.optional(), set: id.optional(), name: z.string().optional() }), async (hub, input) => {
    const manifest = await new MockupSet(resolve(input.source)).loadManifest();
    const project = await targetProject(hub, input);
    const r = { project: project.id, set: input.set ?? slug(input.name ?? manifest.value.name) };
    await hub.library.importSet(input.source, r, input.name);
    hub.libraryChanged();
    return describe(hub, r);
  }),
  "library.export": op("local", z.strictObject({ ref, dest: z.string(), force: z.boolean() }), async (hub, input) => ({ dir: await hub.library.exportSet(input.ref, input.dest, input.force) })),
  "project.create": op("write", z.strictObject({ id, name: z.string().min(1) }), async (hub, input) => {
    const project = await hub.library.createProject(input.id, input.name, []);
    hub.libraryChanged();
    return project;
  }),
  "project.update": op("write", z.strictObject({ id, name: z.string().min(1).optional(), addRepos: z.array(z.string()).optional() }), async (hub, input) => {
    const { id: project, name, addRepos } = input;
    const result = await hub.library.updateProject(project, { ...(name ? { name } : {}), ...(addRepos ? { addRepos } : {}) });
    hub.libraryChanged();
    return result;
  }),

  // Sets --------------------------------------------------------------------
  "set.view": op("read", z.strictObject({ ref }), (hub, input) => hub.view(input.ref)),
  "set.context": op("read", z.strictObject({ ref }), async (hub, input) => {
    const view = await hub.view(input.ref);
    return { markdown: contextMarkdown(view, hub.library.setDir(input.ref), hub.url(paths.set(input.ref))), view };
  }),
  "set.update": op(
    "write",
    z.strictObject({ ref, name: z.string().min(1).optional(), description: z.string().optional(), language: z.string().optional(), devices: z.array(deviceSlot).min(1).optional(), display: display.optional(), a11y: a11yOptions.optional() }),
    async (hub, { ref: r, ...patch }) => {
      const given = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as ops.ManifestPatch;
      const result = await change(hub, r, (set) => ops.updateManifest(set, given));
      hub.libraryChanged();
      return result;
    },
  ),
  "set.archive": op("write", z.strictObject({ ref, archived: z.boolean() }), async (hub, input) => {
    await hub.library.setArchived(input.ref, input.archived);
    hub.libraryChanged();
    return { ok: true };
  }),
  "set.trash": op("write", z.strictObject({ ref }), async (hub, input) => {
    const entry = await hub.library.trashSet(input.ref);
    hub.libraryChanged();
    return entry;
  }),
  "set.put": op("local", z.strictObject({ ref, source: z.string(), dest: z.string() }), (hub, input) => change(hub, input.ref, (set) => ops.put(set, input.source, input.dest))),
  "set.validate": op("read", z.strictObject({ ref, page: id.optional(), round: id.optional() }), async (hub, input) => {
    const target = input.page ? { page: input.page, ...(input.round ? { round: input.round } : {}) } : undefined;
    return { problems: await validateSet(await hub.library.open(input.ref), target) };
  }),

  "trash.list": op("read", none, (hub) => hub.library.trash()),
  "trash.restore": op("write", z.strictObject({ id: z.string() }), async (hub, input) => {
    const r = await hub.library.restore(input.id);
    hub.libraryChanged();
    return describe(hub, r);
  }),
  "trash.purge": op("write", z.strictObject({ id: z.string() }), async (hub, input) => {
    await hub.library.purge(input.id);
    hub.libraryChanged();
    return { ok: true };
  }),

  // Pages, rounds and variations --------------------------------------------
  "page.add": op("write", z.strictObject({ ref, page: id, title: z.string().min(1), phase: z.enum(["language", "pages"]), summary: z.string().optional() }), (hub, input) =>
    change(hub, input.ref, (set) => ops.addPage(set, input.page, { title: input.title, phase: input.phase, ...(input.summary ? { summary: input.summary } : {}) })),
  ),
  "page.status": op("write", z.strictObject({ ref, page: id, status: z.enum(["exploring", "converging", "implemented"]) }), (hub, input) => change(hub, input.ref, (set) => ops.setStatus(set, input.page, input.status))),
  "page.approve": op("write", z.strictObject({ ...inRound, variation: id, version, state: id.optional(), by: z.enum(["user", "agent"]) }), (hub, { ref: r, page, state, ...a }) =>
    change(hub, r, (set) => ops.approve(set, page, { ...a, ...(state ? { state } : {}) })),
  ),
  "round.add": op("write", z.strictObject({ ...inRound, title: z.string().min(1), kind: z.enum(["divergent", "converged"]), brief: z.string().optional(), questions: z.array(question).optional() }), (hub, input) =>
    change(hub, input.ref, async (set) => {
      const { title, kind, brief, questions } = input;
      await ops.addRound(set, input.page, input.round, { title, kind, ...(brief !== undefined ? { brief } : {}), ...(questions ? { questions } : {}) });
      return { dir: set.roundDir(input.page, input.round) };
    }),
  ),
  "round.edit": op("write", z.strictObject({ ...inRound, title: z.string().min(1).optional(), brief: z.string().optional(), questions: z.array(question).optional() }), (hub, input) =>
    change(hub, input.ref, (set) => {
      const { title, brief, questions } = input;
      return ops.editRound(set, input.page, input.round, { ...(title ? { title } : {}), ...(brief !== undefined ? { brief } : {}), ...(questions ? { questions } : {}) });
    }),
  ),
  "variation.add": op("local", z.strictObject({ ...inRound, variation }), (hub, input) => change(hub, input.ref, (set) => ops.addVariation(set, input.page, input.round, input.variation))),
  "round.resolved": op("read", z.strictObject({ ...inRound, version: version.nullable() }), async (hub, input) => {
    const set = await hub.library.open(input.ref);
    return input.version === null ? (await liveRound(set, input.page, input.round)).resolved : ops.loadSnapshot(set, input.page, input.round, input.version);
  }),

  // Review ------------------------------------------------------------------
  "round.present": op("write", z.strictObject(inRound), async (hub, input) => {
    const result = await change(hub, input.ref, (set) => ops.present(set, input.page, input.round));
    const view = await hub.view(input.ref);
    const page = view.pages.find((p) => p.id === input.page);
    const round = pageOk(page) ? page.rounds.find((r) => r.id === input.round) : undefined;
    await hub.presented({
      ref: input.ref,
      setName: view.manifest.name,
      page: input.page,
      pageTitle: pageOk(page) ? page.title : input.page,
      round: input.round,
      roundTitle: round?.title ?? input.round,
      roundName: round?.title ?? input.round,
      version: result.version,
      at: new Date().toISOString(),
    });
    return { ...result, url: `${hub.url(paths.target(input.ref, input.page, input.round))}?version=${result.version}` };
  }),
  "round.feedback": op("read", z.strictObject({ ...inRound, version: version.optional() }), async (hub, input, _signal, agent) => {
    const set = await hub.library.open(input.ref);
    const presentation = await ops.getPresentation(set, input.page, input.round, input.version);
    return giveFeedback(hub, input.ref, input.page, input.round, presentation, agent);
  }),
  /** Where a sent comment is. It doesn't give its text, so it doesn't make the answer read. */
  "round.comment": op("read", z.strictObject({ ...inRound, version: version.optional(), number: z.number().int().positive() }), async (hub, input) => {
    const set = await hub.library.open(input.ref);
    const found = await ops.getComment(set, input.page, input.round, input.number, input.version);
    return { version: found.version, url: commentUrl(hub, input.ref, await ops.loadSnapshot(set, input.page, input.round, found.version), found.version, found.comment) };
  }),
  "round.wait": op("write", z.strictObject({ ...inRound, version, after: z.number().int().nonnegative(), ms: z.number().int().min(0).max(60_000) }), async (hub, input, signal, agent) => {
    const set = await hub.library.open(input.ref);
    const target = { key: refKey(input.ref), page: input.page, round: input.round, version: input.version, agent };
    const presentation = await hub.waitForFeedback(target, input.after, input.ms, () => ops.getPresentation(set, input.page, input.round, input.version), signal);
    if (!presentation) return null;
    if (agent) hub.seen(input.ref, agent); // It has something to do again.
    return giveFeedback(hub, input.ref, input.page, input.round, presentation, agent);
  }),
  "round.submit": op("write", z.strictObject({ ...inRound, feedback: z.looseObject({ version }) }), async (hub, input) => {
    const { page, round, feedback } = input;
    /** An agent was waiting for this, so it has the answer at once. */
    const waited = hub.waiting(refKey(input.ref)).some((w) => w.page === page && w.round === round && w.version === feedback.version);
    return { waited, presentation: await change(hub, input.ref, (set) => ops.submitFeedback(set, page, round, feedback.version, feedback)) };
  }),
  "round.log": op("write", z.strictObject({ ...inRound, version, text: z.string().min(1) }), (hub, input) =>
    change(hub, input.ref, async (set) => {
      await ops.logDecision(set, input.page, input.round, input.version, input.text);
      return { ok: true };
    }),
  ),
  inbox: op("read", z.strictObject({ project: id.optional() }), async (hub, input) => {
    const { awaiting, unhandled } = await hub.overview();
    const mine = (o: { ref: SetRef }) => !input.project || o.ref.project === input.project;
    return { awaiting: awaiting.filter(mine), answered: unhandled.filter(mine) };
  }),

  // Devices -----------------------------------------------------------------
  "devices.list": op("read", z.strictObject({ ref: ref.optional() }), async (hub, input) => {
    const set = input.ref ? await hub.library.open(input.ref) : new MockupSet(hub.library.root);
    return Object.fromEntries(await set.loadDevices());
  }),
  "devices.add": op("write", z.strictObject({ ref, definition: z.unknown() }), (hub, input) => change(hub, input.ref, (set) => ops.addDevice(set, input.definition))),
} satisfies Record<string, unknown>;

type Table = typeof rpc;
export type RpcName = keyof Table;
export type RpcInput<N extends RpcName> = z.input<Table[N]["input"]>;
export type RpcOutput<N extends RpcName> = Awaited<ReturnType<Table[N]["run"]>>;

export function findOp(name: string): Op<z.ZodType, unknown> {
  if (!Object.hasOwn(rpc, name)) throw notFoundError(`Unknown operation "${name}"`);
  return rpc[name as RpcName] as unknown as Op<z.ZodType, unknown>;
}

export function parseInput(name: string, input: unknown): unknown {
  const parsed = findOp(name).input.safeParse(input);
  if (!parsed.success) throw usageError(`Invalid input for ${name}`, parsed.error.issues.map((i) => `${i.path.join(".") || "(input)"}: ${i.message}`));
  return parsed.data;
}

