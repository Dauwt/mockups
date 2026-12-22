/**
 * One mockup set on disk: loading its manifests, resolving rounds (§5) and
 * validating references (§2).
 */
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_DISPLAY, freezeBrowser, withBrowser } from "./display.ts";
import { notFoundError, usageError, validationError } from "./errors.ts";
import { exists, readJson, withWriteLock, type LoadedJson } from "./fsutil.ts";
import {
  device as deviceSchema,
  feedbackFile,
  ID_PATTERN,
  pageManifest,
  setManifest,
  roundManifest,
  type Device,
  type DeviceSlot,
  type FeedbackFile,
  type PageManifest,
  type SetManifest,
  type ResolvedRound,
  type RoundManifest,
  type Theme,
} from "./schema.ts";

/** Package root: two levels above src/core/ or dist/core/. */
export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const BUILTIN_DEVICES_DIR = join(PACKAGE_ROOT, "devices");

async function readDevices(dir: string, label: (path: string) => string): Promise<Map<string, Device>> {
  const map = new Map<string, Device>();
  if (!(await exists(dir))) return map;
  const names = (await readdir(dir)).filter((name) => name.endsWith(".json")).sort();
  for (const { name, value } of await Promise.all(names.map(async (name) => ({ name, ...(await readJson(join(dir, name), deviceSchema, label(join(dir, name)))) })))) {
    if (`${value.id}.json` !== name) throw validationError(`${name}: device id "${value.id}" must match the file name`);
    map.set(value.id, value);
  }
  return map;
}

let builtin: Promise<Map<string, Device>> | undefined;
/** The catalogue shipped with the package, read once: it only changes with a release. */
export const builtinDevices = (): Promise<ReadonlyMap<string, Device>> => (builtin ??= readDevices(BUILTIN_DEVICES_DIR, (path) => path));

export class MockupSet {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  get manifestPath() {
    return join(this.dir, "mockups.json");
  }
  get stateDir() {
    return join(this.dir, ".mockups");
  }
  get snapshotsDir() {
    return join(this.stateDir, "snapshots");
  }
  /** Images of feedback that was sent, and the ones that weren't yet (image-store.ts). */
  get imagesDir() {
    return join(this.stateDir, "images");
  }
  get uploadsDir() {
    return join(this.stateDir, "uploads");
  }
  get sharedDir() {
    return join(this.dir, "shared");
  }
  pageDir(page: string) {
    return join(this.dir, "pages", page);
  }
  pagePath(page: string) {
    return join(this.pageDir(page), "page.json");
  }
  roundDir(page: string, round: string) {
    return join(this.pageDir(page), round);
  }
  roundPath(page: string, round: string) {
    return join(this.roundDir(page, round), "round.json");
  }
  feedbackPath(page: string, round: string) {
    return join(this.roundDir(page, round), "feedback.json");
  }
  snapshotDir(page: string, round: string, version: number) {
    return join(this.snapshotsDir, page, round, `v${version}`);
  }

  loadManifest(): Promise<LoadedJson<SetManifest>> {
    return readJson(this.manifestPath, setManifest, "mockups.json");
  }

  async loadPage(page: string): Promise<LoadedJson<PageManifest>> {
    const loaded = await readJson(this.pagePath(page), pageManifest, `pages/${page}/page.json`);
    if (loaded.value.id !== page) {
      throw validationError(`pages/${page}/page.json: id "${loaded.value.id}" must equal the folder name "${page}"`);
    }
    return loaded;
  }

  async loadRound(page: string, round: string): Promise<LoadedJson<RoundManifest>> {
    const loaded = await readJson(this.roundPath(page, round), roundManifest, `pages/${page}/${round}/round.json`);
    if (loaded.value.id !== round) {
      throw validationError(`pages/${page}/${round}/round.json: id "${loaded.value.id}" must equal the folder name "${round}"`);
    }
    return loaded;
  }

  async loadFeedback(page: string, round: string): Promise<LoadedJson<FeedbackFile> | null> {
    if (!(await exists(this.feedbackPath(page, round)))) return null;
    return readJson(this.feedbackPath(page, round), feedbackFile, `pages/${page}/${round}/feedback.json`);
  }

  /** Built-in devices merged with the set's own; the set wins (§8). */
  async loadDevices(): Promise<Map<string, Device>> {
    const [known, own] = await Promise.all([builtinDevices(), readDevices(join(this.dir, "devices"), (path) => relative(this.dir, path))]);
    const map = new Map(known);
    for (const [id, device] of own) map.set(id, withBrowser(device, known));
    return map;
  }
}

export interface Target {
  page: string;
  round?: string;
  variation?: string;
}

/** Parses "page", "page/round" or "page/round/variation". */
export function parseTarget(text: string | undefined, need: "page" | "round" | "variation" | "any" = "any"): Target {
  if (!text) throw usageError("A target is required (page, page/round or page/round/variation)");
  const parts = text.split("/").filter(Boolean);
  if (parts.length === 0 || parts.length > 3 || !parts.every((p) => ID_PATTERN.test(p))) {
    throw usageError(`Invalid target "${text}"`, ["Use lowercase kebab-case ids: page, page/round or page/round/variation."]);
  }
  const [page, round, variation] = parts as [string, string?, string?];
  const depth = { page: 1, round: 2, variation: 3 } as const;
  if (need !== "any" && parts.length !== depth[need]) {
    throw usageError(`Expected a ${need} target, got "${text}"`);
  }
  return { page, round, variation };
}

/** Resolves devices, states and themes for a round (§5). */
export function resolveRound(
  manifest: SetManifest,
  page: string,
  round: RoundManifest,
  devices: Map<string, Device>,
  version: number | null,
): ResolvedRound {
  const roundDevices = round.devices ?? manifest.devices;
  const used: Record<string, Device> = {};
  const use = (slots: DeviceSlot[]) => {
    for (const slot of slots) {
      const d = devices.get(slot.device);
      if (d) used[d.id] = freezeBrowser(d);
    }
  };
  use(roundDevices);
  const variations = round.variations.map((v) => ({
    ...v,
    states: (v.states ?? [{ id: "default", label: "Default" }]).map((s) => {
      const stateDevices = s.devices ?? roundDevices;
      use(stateDevices);
      const themes: Theme[] = s.themes ? manifest.themes.filter((t) => s.themes!.includes(t)) : [...manifest.themes];
      return { ...s, query: s.query ?? "", devices: stateDevices, themes };
    }),
  }));
  const { devices: _omit, ...rest } = round;
  return { ...rest, page, version, devices: roundDevices, display: manifest.display ?? DEFAULT_DISPLAY, variations, deviceDefinitions: used };
}

export interface Problem {
  level: "error" | "warning";
  where: string;
  message: string;
}

function checkSlots(slots: DeviceSlot[], where: string, devices: Map<string, Device>, out: Problem[]) {
  for (const [i, slot] of slots.entries()) {
    const d = devices.get(slot.device);
    if (!d) out.push({ level: "error", where: `${where}[${i}]`, message: `unknown device "${slot.device}"` });
    else if (!d.orientations[slot.orientation]) {
      out.push({ level: "error", where: `${where}[${i}]`, message: `device "${slot.device}" has no ${slot.orientation} orientation` });
    }
  }
}

function duplicates(ids: string[]): string[] {
  return ids.filter((x, i) => ids.indexOf(x) !== i);
}

/** Validates a round's manifest against the set and its files (§2, §5). */
export async function validateRound(set: MockupSet, manifest: SetManifest, page: string, round: RoundManifest, devices: Map<string, Device>): Promise<Problem[]> {
  const out: Problem[] = [];
  const base = `pages/${page}/${round.id}/round.json`;
  if (round.devices) checkSlots(round.devices, `${base}: devices`, devices, out);
  for (const d of duplicates(round.variations.map((v) => v.id))) out.push({ level: "error", where: base, message: `duplicate variation id "${d}"` });
  for (const d of duplicates(round.questions.map((q) => q.id))) out.push({ level: "error", where: base, message: `duplicate question id "${d}"` });
  const variationIds = new Set(round.variations.map((v) => v.id));
  for (const q of round.questions) {
    if (q.options?.some((o) => /^other\s*(?:…|\.{3})?$/i.test(o))) out.push({ level: "warning", where: base, message: `question "${q.id}" has an option "Other"; the app adds that one itself` });
    for (const a of q.about ?? []) {
      if (!variationIds.has(a)) out.push({ level: "error", where: `${base}: question ${q.id}`, message: `about refers to unknown variation "${a}"` });
    }
  }
  const roundDir = set.roundDir(page, round.id);
  for (const v of round.variations) {
    const where = `${base}: variation ${v.id}`;
    for (const d of duplicates((v.states ?? []).map((s) => s.id))) out.push({ level: "error", where, message: `duplicate state id "${d}"` });
    for (const s of v.states ?? []) {
      if (s.devices) checkSlots(s.devices, `${where}: state ${s.id}: devices`, devices, out);
      if (s.themes && !s.themes.some((t) => manifest.themes.includes(t))) {
        out.push({ level: "error", where: `${where}: state ${s.id}`, message: "themes has none of the set's themes" });
      }
    }
    const file = resolve(roundDir, v.file);
    if (!isInside(roundDir, file)) {
      out.push({ level: "error", where, message: `file "${v.file}" must be inside the round folder` });
      continue;
    }
    if (![".html", ".htm"].includes(extname(file).toLowerCase())) {
      out.push({ level: "error", where, message: `file "${v.file}" must be an .html file` });
    }
    if (!(await exists(file))) out.push({ level: "error", where, message: `file "${v.file}" does not exist` });
  }
  out.push(...(await checkReferences(set, page, round.id)));
  return out;
}

export function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith(sep) && !/^[a-zA-Z]:/.test(rel));
}

const SKIP_SCHEMES = /^(?:data:|blob:|about:|mailto:|tel:|javascript:|#)/i;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:)?\/\//i;
// Attributes must follow whitespace, so `data-src="…"` in a CSS selector or `[src="…"]` doesn't count.
const ATTR_REF = /\s(?:src|href|poster|data|action)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const SRCSET_REF = /\ssrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const SCRIPT_BODY = /(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi;
const CSS_REF = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')/gi;
const ALLOWED_ROOT = new Set(["/_mockups/runtime.js"]);

function referencesIn(source: string, kind: "html" | "css"): string[] {
  // Script bodies build markup in strings ('<img src="'+x+'">'); only the <script> tags themselves are checked.
  const text = kind === "html" ? source.replace(SCRIPT_BODY, "$1$2") : source;
  const refs: string[] = [];
  const collect = (re: RegExp, split = false) => {
    for (const m of text.matchAll(re)) {
      const value = m.slice(1).find((g) => g !== undefined);
      if (value === undefined) continue;
      if (split) refs.push(...value.split(",").map((part) => part.trim().split(/\s+/)[0] ?? "").filter(Boolean));
      else refs.push(value.trim());
    }
  };
  if (kind === "html") {
    collect(ATTR_REF);
    collect(SRCSET_REF, true);
  }
  collect(CSS_REF);
  return refs;
}

/**
 * Checks every relative reference in the round's HTML and CSS files (§2):
 * root-relative URLs and references outside the round folder or shared/ are
 * errors; external URLs are warnings; missing files are errors.
 */
export async function checkReferences(set: MockupSet, page: string, round: string): Promise<Problem[]> {
  const out: Problem[] = [];
  const roundDir = set.roundDir(page, round);
  if (!(await exists(roundDir))) return out;
  const roots = [roundDir, set.sharedDir];
  const files = [...(await walk(roundDir)), ...((await exists(set.sharedDir)) ? await walk(set.sharedDir) : [])];
  for (const file of files) {
    const ext = extname(file).toLowerCase();
    const kind = ext === ".html" || ext === ".htm" ? "html" : ext === ".css" ? "css" : null;
    if (!kind) continue;
    const where = relative(set.dir, file).replaceAll("\\", "/");
    const text = await readFile(file, "utf8");
    for (const ref of new Set(referencesIn(text, kind))) {
      if (!ref || SKIP_SCHEMES.test(ref) || ref.startsWith("?") || ref.includes("${")) continue;
      if (EXTERNAL.test(ref)) {
        out.push({ level: "warning", where, message: `external reference ${ref} is not frozen in snapshots` });
        continue;
      }
      const path = ref.split(/[?#]/)[0]!;
      if (path.startsWith("/")) {
        if (!ALLOWED_ROOT.has(path)) out.push({ level: "error", where, message: `root-relative reference "${ref}"; use a relative path` });
        continue;
      }
      if (!path) continue;
      let decoded: string;
      try {
        decoded = decodeURIComponent(path);
      } catch {
        out.push({ level: "error", where, message: `reference "${ref}" is not valid URL encoding` });
        continue;
      }
      const target = resolve(dirname(file), decoded);
      if (!roots.some((r) => isInside(r, target))) {
        out.push({ level: "error", where, message: `reference "${ref}" leaves the round folder and shared/` });
      } else if (!(await exists(target))) {
        out.push({ level: "error", where, message: `reference "${ref}" points to a missing file` });
      }
    }
  }
  return out;
}

export async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(path)));
    else if (entry.isFile()) out.push(path);
  }
  return out;
}

/** Validates the whole set or one page/round. Returns problems; never throws for content issues. */
export async function validateSet(set: MockupSet, target?: Target): Promise<Problem[]> {
  const out: Problem[] = [];
  const collect = async <T>(fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (err) {
      const e = err as { message: string; details?: string[] };
      if (e.details?.length) for (const d of e.details) out.push({ level: "error", where: e.message, message: d });
      else out.push({ level: "error", where: "", message: e.message });
      return null;
    }
  };
  const manifest = await collect(() => set.loadManifest());
  if (!manifest) return out;
  const devices = await collect(() => set.loadDevices());
  if (!devices) return out;
  checkSlots(manifest.value.devices, "mockups.json: devices", devices, out);
  for (const d of duplicates(manifest.value.pages)) out.push({ level: "error", where: "mockups.json", message: `duplicate page "${d}"` });
  if (manifest.value.defaultTheme && !manifest.value.themes.includes(manifest.value.defaultTheme)) {
    out.push({ level: "error", where: "mockups.json", message: "defaultTheme is not one of themes" });
  }
  const pages = target ? [target.page] : manifest.value.pages;
  if (target && !manifest.value.pages.includes(target.page)) {
    out.push({ level: "error", where: "mockups.json", message: `page "${target.page}" is not listed in pages` });
  }
  for (const page of pages) {
    const loaded = await collect(() => set.loadPage(page));
    if (!loaded) continue;
    const pageValue = loaded.value;
    for (const d of duplicates(pageValue.rounds)) out.push({ level: "error", where: `pages/${page}/page.json`, message: `duplicate round "${d}"` });
    if ((pageValue.status === "approved" || pageValue.status === "implemented") && !pageValue.approved) {
      out.push({ level: "error", where: `pages/${page}/page.json`, message: `status "${pageValue.status}" requires approved` });
    }
    const rounds = target?.round ? [target.round] : pageValue.rounds;
    if (target?.round && !pageValue.rounds.includes(target.round)) {
      out.push({ level: "error", where: `pages/${page}/page.json`, message: `round "${target.round}" is not listed in rounds` });
    }
    for (const round of rounds) {
      const r = await collect(() => set.loadRound(page, round));
      if (!r) continue;
      out.push(...(await validateRound(set, manifest.value, page, r.value, devices)));
      await collect(() => set.loadFeedback(page, round));
    }
  }
  return out;
}

/** Resolves a real path and checks it stays under `root` (no symlink escapes). */
export async function safeRealpath(root: string, path: string): Promise<string | null> {
  try {
    const [realRoot, real] = await Promise.all([realpath(root), realpath(path)]);
    if (!isInside(realRoot, real)) return null;
    const info = await stat(real);
    return info.isFile() ? real : null;
  } catch {
    return null;
  }
}

/** Runs `fn` while holding the set's write lock. A set that was moved away meanwhile isn't brought back by it. */
export async function withSetLock<T>(set: MockupSet, fn: () => Promise<T>): Promise<T> {
  const present = async () => {
    if (!(await exists(join(set.dir, "mockups.json")))) throw notFoundError("This mockup set doesn't exist any more", ["Run `mockups list`, or `mockups trash` to see deleted sets."]);
  };
  await present();
  return withWriteLock(set.stateDir, async () => {
    await present();
    return fn();
  });
}
