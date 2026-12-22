/**
 * State-changing operations on one mockup set, called by the server. Every write runs
 * under the set's write lock (§11).
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { A11yCheck } from "./a11y.ts";
import { conflictError, notFoundError, usageError, validationError } from "./errors.ts";
import { withBrowser } from "./display.ts";
import { commentLines, commentViews, mentionLines, type CommentView } from "./comment-view.ts";
import { exists, move, randomToken, sha256, toJson, writeAtomic, writeJsonChecked } from "./fsutil.ts";
import { imageCount, imagesOf } from "./image.ts";
import { keepImages, withImagePaths } from "./image-store.ts";
import { builtinDevices, isInside, MockupSet, resolveRound, validateRound, withSetLock, type Problem } from "./set.ts";
import {
  device as deviceSchema,
  feedbackSubmission,
  question as questionSchema,
  setManifest as setManifestSchema,
  formatIssues,
  type Approval,
  type DeviceSlot,
  type Display,
  type FeedbackFile,
  type PageManifest,
  type PageStatus,
  type Question,
  type Presentation,
  type SetManifest,
  type ResolvedRound,
  type RoundManifest,
  type Variation,
} from "./schema.ts";

const now = () => new Date().toISOString();

export function parseDeviceSlot(text: string): DeviceSlot {
  const [device, orientation] = text.split(":");
  if (!device || (orientation !== "portrait" && orientation !== "landscape")) {
    throw usageError(`Invalid device "${text}"`, ["Use <device-id>:<portrait|landscape>, e.g. ipad-10:landscape."]);
  }
  return { device, orientation };
}

// init ----------------------------------------------------------------------

const SPEC_TEMPLATE = `# Design language

Status: not decided yet. The UI-design process fills this in once the overall look is agreed.

## Who it is for

## Principles

## Tokens

Colour and type tokens live in \`shared/tokens.css\`. Name colours \`--color-*\` and fonts \`--font-*\`
so the viewer can show them.

## Components

## Layout per device
`;

const TOKENS_TEMPLATE = `/* Shared design tokens. Mockups link this file with a relative path. */
:root {
  --color-bg: #ffffff;
  --color-ink: #1d1c1a;
  --font-body: system-ui, sans-serif;
}
:root[data-theme="dark"] {
  --color-bg: #1c1b19;
  --color-ink: #ece9e2;
}
`;

export interface NewSet {
  name: string;
  devices: DeviceSlot[];
  description?: string;
  language?: string;
  display?: Display;
}

/** Creates an empty mockup set at `dir`. */
export async function init(dir: string, input: NewSet): Promise<MockupSet> {
  const set = new MockupSet(resolve(dir));
  if (await exists(set.manifestPath)) throw usageError(`${set.manifestPath} already exists`);
  const manifest: SetManifest = {
    schema: 1,
    name: input.name,
    ...(input.description ? { description: input.description } : {}),
    ...(input.language ? { language: input.language } : {}),
    devices: input.devices,
    themes: ["light", "dark"],
    ...(input.display ? { display: input.display } : {}),
    pages: [],
  };
  await mkdir(set.sharedDir, { recursive: true });
  await mkdir(join(set.dir, "pages"), { recursive: true });
  await writeFile(join(set.dir, "SPEC.md"), SPEC_TEMPLATE);
  await writeFile(join(set.sharedDir, "tokens.css"), TOKENS_TEMPLATE);
  await writeAtomic(set.manifestPath, toJson(manifest));
  return set;
}

export interface ManifestPatch {
  name?: string;
  description?: string;
  language?: string;
  devices?: DeviceSlot[];
  display?: Display;
  /** The checks `mockups a11y` leaves out; none removes the option. */
  a11y?: { skip: A11yCheck[] };
}

/** Changes the set's name, description, language, default devices, display or accessibility checks. */
export async function updateManifest(set: MockupSet, patch: ManifestPatch): Promise<SetManifest> {
  return withSetLock(set, async () => {
    const loaded = await set.loadManifest();
    const parsed = setManifestSchema.safeParse({ ...loaded.value, ...patch });
    if (parsed.success && !parsed.data.a11y?.skip.length) delete parsed.data.a11y;
    if (!parsed.success) throw validationError("Invalid set details", formatIssues(parsed.error));
    await writeJsonChecked(set.manifestPath, parsed.data, loaded.hash);
    return parsed.data;
  });
}

// pages and rounds ----------------------------------------------------------

export async function addPage(set: MockupSet, page: string, opts: { title: string; phase: "language" | "pages"; summary?: string }) {
  return withSetLock(set, async () => {
    const manifest = await set.loadManifest();
    if (await exists(set.pagePath(page))) throw usageError(`Page "${page}" already exists`);
    const value: PageManifest = { schema: 1, id: page, title: opts.title, phase: opts.phase, status: "exploring", rounds: [] };
    if (opts.summary) value.summary = opts.summary;
    await writeAtomic(set.pagePath(page), toJson(value));
    if (!manifest.value.pages.includes(page)) {
      await writeJsonChecked(set.manifestPath, { ...manifest.value, pages: [...manifest.value.pages, page] }, manifest.hash);
    }
    return value;
  });
}

export async function addRound(
  set: MockupSet,
  page: string,
  round: string,
  opts: { title: string; kind: "divergent" | "converged"; brief?: string; questions?: unknown },
) {
  return withSetLock(set, async () => {
    const loaded = await set.loadPage(page);
    if (await exists(set.roundPath(page, round))) throw usageError(`Round "${page}/${round}" already exists`);
    // The round has no variations yet, so it is written without schema validation; `add` fills it in.
    const value = { schema: 1, id: round, title: opts.title, kind: opts.kind, brief: opts.brief ?? "", variations: [], questions: parseQuestions(opts.questions ?? []) };
    await writeAtomic(set.roundPath(page, round), toJson(value));
    if (!loaded.value.rounds.includes(round)) {
      await writeJsonChecked(set.pagePath(page), { ...loaded.value, rounds: [...loaded.value.rounds, round] }, loaded.hash);
    }
    return value;
  });
}

function parseQuestions(value: unknown): Question[] {
  const parsed = questionSchema.array().safeParse(value);
  if (!parsed.success) throw validationError("Invalid questions", formatIssues(parsed.error));
  return parsed.data;
}

/** Updates a round's title, brief or questions without hand-editing round.json. */
export async function editRound(set: MockupSet, page: string, round: string, patch: { title?: string; brief?: string; questions?: unknown }) {
  return withSetLock(set, async () => {
    const loaded = await loadRoundLoose(set, page, round);
    const value: RoundManifest = {
      ...loaded.value,
      ...(patch.title ? { title: patch.title } : {}),
      ...(patch.brief !== undefined ? { brief: patch.brief } : {}),
      ...(patch.questions !== undefined ? { questions: parseQuestions(patch.questions) } : {}),
    };
    await writeJsonChecked(set.roundPath(page, round), value, loaded.hash);
    return value;
  });
}

/** Reads round.json allowing an empty variations list (a round just created by `round add`). */
async function loadRoundLoose(set: MockupSet, page: string, round: string): Promise<{ value: RoundManifest; hash: string }> {
  const path = set.roundPath(page, round);
  if (!(await exists(path))) throw notFoundError(`Round "${page}/${round}" does not exist`, ["Create it with `mockups round add`."]);
  const raw = await readFile(path, "utf8");
  const parsed = JSON.parse(raw) as RoundManifest;
  if (Array.isArray(parsed.variations) && parsed.variations.length === 0) {
    return { value: parsed, hash: sha256(raw) };
  }
  return set.loadRound(page, round);
}

/**
 * Registers a variation. `file` is absolute: a file already in the round folder
 * is registered in place; any other file is copied in as `<variation>.html`.
 */
export async function addVariation(set: MockupSet, page: string, round: string, variation: Variation) {
  return withSetLock(set, async () => {
    const loaded = await loadRoundLoose(set, page, round);
    const roundDir = set.roundDir(page, round);
    const source = resolve(roundDir, variation.file);
    if (!(await exists(source))) throw notFoundError(`File ${variation.file} does not exist`);
    let file = source;
    if (!isInside(roundDir, source)) {
      file = join(roundDir, `${variation.id}.html`);
      await cp(source, file);
    }
    const entry: Variation = { ...variation, file: relative(roundDir, file).replaceAll("\\", "/") };
    const known = loaded.value.variations.some((v) => v.id === entry.id);
    const variations = known ? loaded.value.variations.map((v) => (v.id === entry.id ? entry : v)) : [...loaded.value.variations, entry];
    await writeJsonChecked(set.roundPath(page, round), { ...loaded.value, variations }, loaded.hash);
    return entry;
  });
}

const PUT_ROOTS = new Set(["pages", "shared", "devices", "SPEC.md"]);

/** Copies a file or folder from anywhere on this computer into the set. */
export async function put(set: MockupSet, source: string, dest: string): Promise<{ path: string; keptFeedback: boolean }> {
  const target = resolve(set.dir, dest);
  const rel = relative(set.dir, target);
  if (!isInside(set.dir, target) || !PUT_ROOTS.has(rel.split(/[\\/]/)[0] ?? "") || rel.endsWith("feedback.json")) {
    throw usageError(`Can't write to "${dest}"`, ["The destination must be under pages/, shared/ or devices/, or be SPEC.md."]);
  }
  if (!(await exists(source))) throw notFoundError(`${source} does not exist`);
  return withSetLock(set, async () => {
    await mkdir(dirname(target), { recursive: true });
    // Feedback is only written by the app: a copied round folder has an old one, which would replace what the user said since.
    let keptFeedback = false;
    const inPages = rel.split(/[\\/]/)[0] === "pages";
    await cp(source, target, {
      recursive: true,
      filter: (path) => {
        const skip = inPages && basename(path) === "feedback.json";
        keptFeedback ||= skip;
        return !skip;
      },
    });
    return { path: target, keptFeedback };
  });
}

// present -------------------------------------------------------------------

export interface LoadedRound {
  manifest: SetManifest;
  round: RoundManifest;
  roundHash: string;
  problems: Problem[];
  resolved: ResolvedRound;
}

/** Loads, validates and resolves a round against the live files. */
export async function loadRound(set: MockupSet, page: string, round: string): Promise<LoadedRound> {
  const [{ value: manifest }, pageLoaded] = await Promise.all([set.loadManifest(), set.loadPage(page)]);
  if (!pageLoaded.value.rounds.includes(round)) throw notFoundError(`Round "${round}" is not listed in pages/${page}/page.json`);
  const loaded = await set.loadRound(page, round);
  const devices = await set.loadDevices();
  const problems = await validateRound(set, manifest, page, loaded.value, devices);
  return { manifest, round: loaded.value, roundHash: loaded.hash, problems, resolved: resolveRound(manifest, page, loaded.value, devices, null) };
}

export function errorsOf(problems: Problem[]): Problem[] {
  return problems.filter((p) => p.level === "error");
}

export const formatProblem = (p: Problem) => `${p.level === "error" ? "error" : "warn "} ${p.where ? `${p.where}: ` : ""}${p.message}`;

function emptyFeedback(): FeedbackFile {
  return { schema: 1, presentations: [] };
}

export async function present(set: MockupSet, page: string, round: string): Promise<{ version: number; warnings: Problem[] }> {
  return withSetLock(set, async () => {
    const loaded = await loadRound(set, page, round);
    const errors = errorsOf(loaded.problems);
    if (errors.length) throw validationError(`Round ${page}/${round} has errors`, errors.map(formatProblem));
    const feedback = (await set.loadFeedback(page, round))?.value ?? emptyFeedback();
    const version = Math.max(0, ...feedback.presentations.map((p) => p.version)) + 1;
    const base = join(set.snapshotsDir, page, round);
    const final = join(base, `v${version}`);
    if (await exists(final)) throw conflictError(`Snapshot v${version} already exists for ${page}/${round}`, [final]);
    const tmp = join(base, `.tmp-${randomToken(6)}`);
    try {
      const roundDir = set.roundDir(page, round);
      await cp(roundDir, join(tmp, "pages", page, round), {
        recursive: true,
        filter: (src) => {
          const rel = relative(roundDir, src);
          return rel !== "feedback.json" && !rel.split(/[\\/]/).some((part) => part.startsWith("."));
        },
      });
      if (await exists(set.sharedDir)) await cp(set.sharedDir, join(tmp, "shared"), { recursive: true });
      await writeFile(join(tmp, "resolved.json"), toJson({ ...loaded.resolved, version }));
      await move(tmp, final);
    } catch (err) {
      await rm(tmp, { recursive: true, force: true });
      throw err;
    }
    const presentation: Presentation = { version, presentedAt: now(), state: "awaiting", revision: 0, verdicts: {}, answers: {} };
    await writeAtomic(set.feedbackPath(page, round), toJson({ ...feedback, presentations: [...feedback.presentations, presentation] }));
    return { version, warnings: loaded.problems.filter((p) => p.level === "warning") };
  });
}

/**
 * What a version froze. The file is never changed; what older versions lack
 * (browser bars, display mode) is filled in from the catalogue and the set.
 */
export async function loadSnapshot(set: MockupSet, page: string, round: string, version: number): Promise<ResolvedRound> {
  const path = join(set.snapshotDir(page, round, version), "resolved.json");
  if (!(await exists(path))) throw notFoundError(`Version ${version} of ${page}/${round} does not exist`);
  const [text, builtin] = await Promise.all([readFile(path, "utf8"), builtinDevices()]);
  const snapshot = JSON.parse(text) as ResolvedRound;
  for (const [id, device] of Object.entries(snapshot.deviceDefinitions)) snapshot.deviceDefinitions[id] = withBrowser(device, builtin);
  if (!snapshot.display) {
    const now = await set.loadManifest().then((m) => m.value.display, () => undefined);
    if (now) snapshot.display = now;
  }
  return snapshot;
}

// feedback ------------------------------------------------------------------

export async function submitFeedback(set: MockupSet, page: string, round: string, version: number, body: unknown): Promise<Presentation> {
  const parsed = feedbackSubmission.safeParse(body);
  if (!parsed.success) throw validationError("Invalid feedback", formatIssues(parsed.error));
  const submission = parsed.data;
  if (submission.version !== version) throw validationError("The body's version does not match the URL");
  const snapshot = await loadSnapshot(set, page, round, version);
  const variationIds = new Set(snapshot.variations.map((v) => v.id));
  const questions = new Map(snapshot.questions.map((q) => [q.id, q]));
  const unknown = [
    ...Object.keys(submission.verdicts).filter((k) => !variationIds.has(k)).map((k) => `unknown variation "${k}"`),
    ...Object.keys(submission.answers).filter((k) => !questions.has(k)).map((k) => `unknown question "${k}"`),
    ...(submission.comments ?? []).flatMap((c) => {
      const states = snapshot.variations.find((v) => v.id === c.variation)?.states;
      return states?.some((s) => s.id === c.state) ? [] : [`comment ${c.number} is on an unknown ${states ? `state "${c.state}"` : `variation "${c.variation}"`}`];
    }),
  ];
  if (unknown.length) throw validationError(`Feedback doesn't match version ${version}`, unknown);
  return withSetLock(set, async () => {
    const loaded = await set.loadFeedback(page, round);
    const file = loaded?.value ?? emptyFeedback();
    const index = file.presentations.findIndex((p) => p.version === version);
    const current = file.presentations[index];
    if (!current) throw notFoundError(`Version ${version} of ${page}/${round} was never presented`);
    if (current.revision !== submission.revision) {
      throw conflictError(`Feedback for v${version} changed since you loaded it (revision ${current.revision})`);
    }
    const comments = submission.comments?.toSorted((a, b) => a.number - b.number);
    // Checked here too: agents and people have used the numbers.
    const moved = comments?.filter((c) => (current.comments ?? []).some((x) => (x.id === c.id) !== (x.number === c.number)));
    // Nor comes back: whoever says "#2" means the one that had it first.
    const reused = comments?.filter((c) => c.number <= (current.lastComment ?? 0) && !(current.comments ?? []).some((x) => x.id === c.id));
    if (reused?.length) throw validationError("The number of a deleted comment can't be used again", reused.map((c) => `comment ${c.number}`));
    if (moved?.length) throw validationError("The number of a comment can't change", moved.map((c) => `comment ${c.number}`));
    await keepImages(set, submission);
    const next: Presentation = {
      ...current,
      state: "answered",
      revision: current.revision + 1,
      answeredAt: now(),
      readAt: null,
      verdicts: submission.verdicts,
      answers: submission.answers,
    };
    if (submission.notes !== undefined) next.notes = submission.notes;
    else delete next.notes;
    if (submission.notesImages?.length) next.notesImages = submission.notesImages;
    else delete next.notesImages;
    if (comments?.length) next.comments = comments;
    else delete next.comments;
    const last = Math.max(current.lastComment ?? 0, submission.lastComment ?? 0, ...(comments ?? []).map((c) => c.number));
    if (last) next.lastComment = last;
    const presentations = file.presentations.map((p, i) => (i === index ? next : p));
    await writeAtomic(set.feedbackPath(page, round), toJson({ ...file, presentations }));
    return next;
  });
}

/** An agent got this answer. False when that was known, or when the user has changed the answer since. */
export async function markRead(set: MockupSet, page: string, round: string, { version, revision }: Pick<Presentation, "version" | "revision">): Promise<boolean> {
  const isUnread = (p: Presentation) => p.version === version && p.revision === revision && p.readAt === null;
  if (!(await set.loadFeedback(page, round))?.value.presentations.some(isUnread)) return false;
  return withSetLock(set, async () => {
    const file = (await set.loadFeedback(page, round))?.value;
    if (!file?.presentations.some(isUnread)) return false;
    await writeAtomic(set.feedbackPath(page, round), toJson({ ...file, presentations: file.presentations.map((p) => (isUnread(p) ? { ...p, readAt: now() } : p)) }));
    return true;
  });
}

export async function getPresentation(set: MockupSet, page: string, round: string, version?: number): Promise<Presentation> {
  const loaded = await set.loadFeedback(page, round);
  const list = loaded?.value.presentations ?? [];
  if (list.length === 0) throw notFoundError(`${page}/${round} has never been presented`, ["Run `mockups present` first."]);
  const found = version === undefined ? list[list.length - 1] : list.find((p) => p.version === version);
  if (!found) throw notFoundError(`Version ${version} of ${page}/${round} was never presented`);
  return found;
}

/** Feedback with everything an agent needs to act on it: absolute paths, and comments with their name and source. */
export type AgentFeedback = Omit<Presentation, "comments"> & { comments?: CommentView[] };
export async function agentFeedback(set: MockupSet, page: string, round: string, p: Presentation): Promise<AgentFeedback> {
  const { comments, ...rest } = withImagePaths(set, p);
  return { ...rest, ...(comments ? { comments: await commentViews(set, page, round, p.version, comments) } : {}) };
}

/** Feedback as markdown for agents: verdicts, answers and notes with their labels, and the path of every image below its text. */
export async function feedbackMarkdown(set: MockupSet, page: string, round: string, p: Presentation, given?: AgentFeedback): Promise<string> {
  const snap = await loadSnapshot(set, page, round, p.version);
  const { verdicts, answers, notesImages, comments = [] } = given ?? (await agentFeedback(set, page, round, p));
  const attached = (indent: string, paths: string[] = []) => paths.map((path) => `${indent}- Image: ${path}`);
  const refers = (indent: string, ...texts: (string | undefined)[]) => mentionLines(texts, comments, indent);
  const lines = [`# Feedback · ${page}/${round} · v${p.version}`, ""];
  lines.push(p.state === "answered" ? `Answered ${p.answeredAt} (revision ${p.revision}).` : "Not answered yet.", "");
  const images = imagesOf(p).length;
  if (images) lines.push(`${imageCount(images)} attached. Each path is below the text it belongs to; open the files.`, "");
  lines.push("## Variations", "");
  for (const v of snap.variations) {
    const f = verdicts[v.id];
    const label = f?.verdict ? { like: "Like", mixed: "Mixed", no: "No" }[f.verdict] : "no verdict";
    lines.push(`- **${v.label}** (${v.id}): ${label}`);
    if (f?.keep || f?.keepImages?.length) lines.push(`  - Keep: ${f.keep || "(see image)"}`, ...refers("    ", f.keep), ...attached("    ", f.keepImages));
    if (f?.note || f?.noteImages?.length) lines.push(`  - Note: ${f.note || "(see image)"}`, ...refers("    ", f.note), ...attached("    ", f.noteImages));
  }
  lines.push("", "## Questions", "");
  for (const [i, q] of snap.questions.entries()) {
    const a = answers[q.id];
    const parts = [...(a?.choice ?? []), ...(a?.text ? [a.text] : [])];
    lines.push(`${i + 1}. ${q.text}`, `   - ${parts.join(" · ") || (a?.images?.length ? "(see image)" : "(no answer)")}`, ...refers("     ", a?.text), ...attached("     ", a?.images));
  }
  lines.push("", ...commentLines(comments, snap, `${page}/${round}`), "## Notes", "", p.notes?.trim() || (notesImages?.length ? "(see image)" : "(none)"));
  const below = [...refers("", p.notes), ...attached("", notesImages)];
  if (below.length) lines.push("", ...below);
  lines.push("");
  return lines.join("\n");
}

/** One comment of a version, sent already. Without a version, of the newest one. */
export async function getComment(set: MockupSet, page: string, round: string, number: number, version?: number) {
  const { version: at, comments = [] } = await getPresentation(set, page, round, version);
  const comment = comments.find((c) => c.number === number);
  if (!comment) throw notFoundError(`${page}/${round} v${at} has no comment ${number}`, [comments.length ? `It has ${comments.map((c) => `#${c.number}`).join(", ")}.` : "It has no comments. `--version` picks another version."]);
  return { version: at, comment };
}

export async function logDecision(set: MockupSet, page: string, round: string, version: number, text: string) {
  return withSetLock(set, async () => {
    await getPresentation(set, page, round, version);
    const loaded = await set.loadRound(page, round);
    const decisions = [...(loaded.value.decisions ?? []), { at: now(), version, text }];
    await writeJsonChecked(set.roundPath(page, round), { ...loaded.value, decisions }, loaded.hash);
  });
}

// status and approval -------------------------------------------------------

export async function approve(set: MockupSet, page: string, a: Omit<Approval, "at">): Promise<PageManifest> {
  const snapshot = await loadSnapshot(set, page, a.round, a.version);
  const v = snapshot.variations.find((x) => x.id === a.variation);
  if (!v) throw notFoundError(`Variation "${a.variation}" is not in ${page}/${a.round} v${a.version}`);
  if (a.state && !v.states.some((s) => s.id === a.state)) throw notFoundError(`State "${a.state}" is not in that variation`);
  return withSetLock(set, async () => {
    const loaded = await set.loadPage(page);
    const approval: Approval = { ...a, at: now() };
    const value: PageManifest = { ...loaded.value, status: "approved", approved: approval, approvals: [...(loaded.value.approvals ?? []), approval] };
    await writeJsonChecked(set.pagePath(page), value, loaded.hash);
    return value;
  });
}

export async function setStatus(set: MockupSet, page: string, status: Exclude<PageStatus, "approved">): Promise<PageManifest> {
  return withSetLock(set, async () => {
    const loaded = await set.loadPage(page);
    const value: PageManifest = { ...loaded.value, status };
    if (status === "implemented") {
      if (!value.approved) throw usageError(`Page "${page}" has no approval`, ["Approve a variation first with `mockups approve`."]);
    } else {
      delete value.approved;
    }
    await writeJsonChecked(set.pagePath(page), value, loaded.hash);
    return value;
  });
}

// devices -------------------------------------------------------------------

export async function addDevice(set: MockupSet, definition: unknown) {
  const parsed = deviceSchema.safeParse(definition);
  if (!parsed.success) throw validationError("Invalid device definition", formatIssues(parsed.error));
  if (parsed.data.sources.length === 0 && !parsed.data.custom) throw validationError("Added devices must list their spec sources in `sources`");
  return withSetLock(set, async () => {
    await writeAtomic(join(set.dir, "devices", `${parsed.data.id}.json`), toJson(parsed.data));
    return parsed.data;
  });
}

/** Applies "a.b.c=value" edits to a copy of an object; values are parsed as JSON when possible. */
export function applySets(base: unknown, sets: string[]): unknown {
  const copy = structuredClone(base) as Record<string, unknown>;
  for (const s of sets) {
    const eq = s.indexOf("=");
    if (eq < 1) throw usageError(`Invalid --set "${s}"`, ["Use path=value, e.g. orientations.portrait.viewport.width=402."]);
    const path = s.slice(0, eq).split(".");
    const raw = s.slice(eq + 1);
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw;
    }
    let node = copy;
    for (const key of path.slice(0, -1)) {
      if (typeof node[key] !== "object" || node[key] === null) node[key] = {};
      node = node[key] as Record<string, unknown>;
    }
    node[path[path.length - 1]!] = value;
  }
  return copy;
}
