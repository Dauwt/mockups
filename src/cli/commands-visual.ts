/** Commands that let an agent see: `shoot`, `diff` and `check` (CONTRACT.md §9). */
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { MergedFinding } from "../core/compare.ts";
import { DEFAULT_DISPLAY, pageArea } from "../core/display.ts";
import { MockupsError, notFoundError, usageError } from "../core/errors.ts";
import { parseDeviceSlot } from "../core/ops.ts";
import { fileChanges, manifestChanges, touches, type FileChanges } from "../core/round-changes.ts";
import type { Device, DeviceSlot, Display, ResolvedRound, ResolvedState, Theme } from "../core/schema.ts";
import { MockupSet } from "../core/set.ts";
import { imageTokens, parseSize, type SheetOptions } from "../core/sheet.ts";
import { pageOk } from "../core/views.ts";
import { displayFrom, emit, flag, given, int, list, log, many, parse, plural, str, text, themesOf, type Values } from "./args.ts";
import { call, currentSet, ensureApp, parseTarget, type OpenSet, type Target } from "./client.ts";
import { setOrigin, viewName } from "./commands-design.ts";
import type { Commands } from "./index.ts";
import type { View } from "./render.ts";
import type { FrameJob } from "./shoot.ts";
import type { ComparisonResult, PairInput, Region, SheetFile, Subject, ViewResult } from "./visual.ts";

export const sheetOptions = { size: text, scale: text, "min-scale": text, columns: text, "no-labels": flag, out: text } as const;
export const pickOptions = { state: many, device: many, theme: many, display: text } as const;
export const pageOptions = { url: text, "wait-for": text, "storage-state": text } as const;
/** More than this is not one question any more. */
const MAX_RENDERS = 40;
const MAX_PAIRS = 120;

export const versionName = (version: number | null) => (version === null ? "live files" : `v${version}`);

function versionsOf(values: Values, key: string): (number | null)[] {
  return list(values, key).flatMap((v) => v.split(",")).map((v) => parseVersion(v, key));
}
export function parseVersion(value: string, key: string): number | null {
  if (value === "live") return null;
  const n = Number(value.replace(/^v/, ""));
  if (!Number.isInteger(n) || n < 1) throw usageError(`--${key} must be a version number, or live`);
  return n;
}
function number(values: Values, key: string, min: number, max: number): number | undefined {
  const raw = str(values, key);
  if (raw === undefined) return undefined;
  const n = raw.endsWith("%") ? Number(raw.slice(0, -1)) / 100 : Number(raw);
  if (!(n >= min && n <= max)) throw usageError(`--${key} must be between ${min} and ${max}`);
  return n;
}

export function sheetFrom(values: Values): SheetOptions {
  const columns = int(values, "columns");
  if (columns === 0) throw usageError("--columns must be 1 or more");
  return { budget: parseSize(str(values, "size")), labels: !values["no-labels"], ...given({ scale: number(values, "scale", 0.05, 4), minScale: number(values, "min-scale", 0.05, 4), columns }) };
}

function regionFrom(values: Values): Region {
  const [element, clip] = [str(values, "element"), str(values, "clip")];
  if ([element, clip, values["full-page"]].filter(Boolean).length > 1) throw usageError("Use only one of --element, --clip and --full-page");
  if (element) return { element };
  if (clip) {
    const [x, y, width, height, ...rest] = clip.split(",").map(Number);
    if (rest.length || ![x, y].every((n) => n! >= 0) || ![width, height].every((n) => n! >= 1)) throw usageError("--clip must be <x>,<y>,<width>,<height> in CSS px, such as 0,80,400,300");
    return { clip: { x: x!, y: y!, width: width!, height: height! } };
  }
  return { fullPage: Boolean(values["full-page"]) };
}

export const slotName = (s: { device: string; orientation: string }) => `${s.device} ${s.orientation}`;
export const one = <T>(items: T[]) => [...new Set(items)];

export function tellSheets(sheets: SheetFile[]): string[] {
  const lines: string[] = [];
  for (const s of sheets) {
    lines.push(`${s.path}  (${s.width}×${s.height}, about ${imageTokens(s.width, s.height).toLocaleString("en-US")} image tokens)`, `  ${s.title || `shown at ${Math.round(s.scale * 100)}%`}`);
  }
  return lines;
}
const boxText = (r: SheetFile["renders"][number]) => `${r.box.x},${r.box.y} ${r.box.width}×${r.box.height}`;

/** Console errors and failed requests, each once with where it happened. */
export function tellErrors(renders: { label: string; errors: string[] }[]): string[] {
  const where = new Map<string, string[]>();
  for (const r of renders) for (const e of r.errors) where.set(e, [...(where.get(e) ?? []), r.label]);
  const lines = [...where].map(([e, at]) => `  ${e.length > 240 ? `${e.slice(0, 240)}…` : e} [${at.length === renders.length && at.length > 1 ? "all renders" : one(at).slice(0, 3).join("; ") + (one(at).length > 3 ? "; …" : "")}]`);
  return lines.length ? ["Errors in the pages:", ...lines.slice(0, 8), ...(lines.length > 8 ? [`  and ${lines.length - 8} more in --json`] : [])] : [];
}

// Which pages -----------------------------------------------------------------

/** Fails with the choices when nothing or something unknown was asked for. */
export function checkStates(rounds: ResolvedRound[], target: Target, states: string[]): void {
  const variations = rounds.flatMap((r) => r.variations);
  if (target.variation && !variations.some((v) => v.id === target.variation)) {
    throw notFoundError(`No variation "${target.variation}" in ${target.page}/${target.round}`, [`It has: ${one(variations.map((v) => v.id)).join(", ")}`]);
  }
  const known = one(variations.filter((v) => !target.variation || v.id === target.variation).flatMap((v) => v.states.map((s) => s.id)));
  const unknown = states.filter((s) => !known.includes(s));
  if (unknown.length) throw notFoundError(`No state "${unknown.join('", "')}"`, [`It has: ${known.join(", ")}`]);
}

export const resolved = (set: OpenSet, page: string, round: string, version: number | null) => call("round.resolved", { ref: set.ref, page, round, version });

/** Fails before any page opens when a file of the command can't be used. */
export async function checkStorageState(values: Values): Promise<void> {
  const file = str(values, "storage-state");
  if (!file) return;
  try {
    JSON.parse(await readFile(resolve(file), "utf8"));
  } catch (err) {
    throw usageError(`--storage-state ${file} can't be read`, [(err as Error).message, "Save one from Playwright: await context.storageState({ path: \"state.json\" })."]);
  }
}

/** Settings of an address outside the app, on one device. */
function externalView(address: string, device: Device, slot: DeviceSlot, theme: Theme, display: Display, values: Values, state?: ResolvedState): View & { display: Display } {
  const area = pageArea(device, slot.orientation, display);
  if (!area) throw notFoundError(`Device ${slot.device} has no ${slot.orientation} orientation`);
  const fill: Record<string, string> = { theme, device: slot.device, orientation: slot.orientation, state: state?.id ?? "", query: state?.query ?? "" };
  const url = address.replace(/\{(theme|device|orientation|state|query)\}/g, (_, key: string) => (key === "query" ? fill[key]! : encodeURIComponent(fill[key]!)));
  return {
    url,
    width: area.page.width,
    height: area.page.height,
    dpr: device.dpr,
    display: area.display,
    external: { theme, safeArea: area.safeArea, ...given({ waitFor: str(values, "wait-for"), storageState: str(values, "storage-state") && resolve(str(values, "storage-state")!) }) },
  };
}
function parseAddress(value: string, base?: string): string {
  let url: URL;
  try {
    url = new URL(value.replaceAll("{", "%7B").replaceAll("}", "%7D"), base);
  } catch {
    throw usageError(`"${value}" isn't an address`, ["Give it with http://, such as http://localhost:3000/dashboard."]);
  }
  if (!/^https?:$/.test(url.protocol)) throw usageError("An address must start with http:// or https://");
  return url.href.replaceAll("%7B", "{").replaceAll("%7D", "}");
}

export async function urlSubjects(values: Values): Promise<{ subjects: (Subject & { device: Device })[]; set: OpenSet | null }> {
  const address = parseAddress(str(values, "url")!);
  // The set's devices when there is a set; any page can be rendered without one.
  const set = await currentSet(values).catch(() => null);
  const known = await call("devices.list", set ? { ref: set.ref } : {});
  const asked = list(values, "device").map(parseDeviceSlot);
  const manifest = set ? (await call("set.view", { ref: set.ref })).manifest : null;
  const slots = asked.length ? asked : (manifest?.devices ?? []);
  if (!slots.length) throw usageError("Say which devices: --device <id>:<portrait|landscape>", ["`mockups device list` has them all."]);
  const themes = themesOf(values).length ? themesOf(values) : (manifest?.themes ?? ["light"]);
  const display = displayFrom(values) ?? manifest?.display ?? DEFAULT_DISPLAY;
  const place = address.replace(/^https?:\/\//, "");
  const subjects = slots.flatMap((slot) => {
    const device = known[slot.device];
    if (!device) throw notFoundError(`Unknown device "${slot.device}"`, ["`mockups device list` has them all."]);
    return themes.map((theme) => {
      const { display: shown, ...view } = externalView(address, device, slot, theme, display, values);
      return { view, device, is: { mockup: place, device: slotName(slot), theme, display: shown === "app" ? "full screen" : "in a browser" } };
    });
  });
  return { subjects, set };
}

const SPLIT = ["mockup", "variation", "state", "device", "theme", "display", "version"];
/** What is compared side by side goes innermost: versions, then themes, then devices. */
function inOrder(subjects: Subject[]): Subject[] {
  const rank = SPLIT.map((k) => one(subjects.map((s) => s.is[k] ?? "")));
  return subjects
    .map((s) => ({ s, at: SPLIT.map((k, i) => rank[i]!.indexOf(s.is[k] ?? "")) }))
    .sort((p, q) => p.at.reduce((d, v, i) => d || v - q.at[i]!, 0))
    .map(({ s }) => ({ ...s, is: Object.fromEntries(SPLIT.filter((k) => s.is[k] !== undefined).map((k) => [k, s.is[k]!])) }));
}

// shoot -----------------------------------------------------------------------

async function shoot(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { ...pickOptions, ...pageOptions, ...sheetOptions, version: many, variation: many, chrome: flag, "full-page": flag, sheet: flag, element: text, clip: text });
  const started = Date.now();
  const url = str(values, "url");
  if (url && positionals.length) throw usageError("Give a target or --url, not both");
  if (!url && (values["wait-for"] || values["storage-state"])) throw usageError("--wait-for and --storage-state are for --url");
  if (values.chrome && (url || values.element || values.clip || values["full-page"])) throw usageError("--chrome draws a whole mockup on its device, so it can't be combined with --url, --element, --clip or --full-page");
  await checkStorageState(values);
  const region = regionFrom(values);
  const options = sheetFrom(values);
  if (!values.sheet && (options.columns || options.minScale)) throw usageError("--columns and --min-scale are for --sheet");
  const zoomed = "element" in region || "clip" in region;

  let subjects: Subject[] = [];
  /** Path of each render when it gets a file of its own, below the output folder. */
  const names = new Map<Subject, string>();
  const jobs: { job: FrameJob; at: string; label: string }[] = [];
  let outDir = str(values, "out") ? resolve(str(values, "out")!) : join(tmpdir(), "mockups-shots");
  let appUrl = "";
  const targets: { page: string; round: string }[] = [];
  let set: OpenSet | null = null;
  const chromeUrl = (job: FrameJob, page: string, round: string, version: number | null) => {
    const u = new URL("/-/frame", appUrl);
    const { variation, state, device, orientation, theme, display } = job;
    for (const [k, v] of Object.entries({ ...set!.ref, page, round, variation, state, device, orientation, theme, display, ...(version === null ? {} : { version }) })) u.searchParams.set(k, String(v));
    return u.href;
  };

  if (url) {
    subjects = (await urlSubjects(values)).subjects;
    for (const s of subjects) names.set(s, `${`${s.is.mockup}`.replace(/[^\w.-]+/g, "-").slice(0, 60)}.${s.is.device!.replace(" ", "-")}.${s.is.theme}${s.is.display === "full screen" ? ".app" : ""}`);
  } else {
    if (!positionals.length) parseTarget(undefined);
    set = await currentSet(values);
    appUrl = (await ensureApp()).url;
    if (!str(values, "out")) outDir = join(set.dir, ".mockups", "shots");
    const origin = await setOrigin(set.ref);
    const { jobsFor } = await import("./shoot.ts");
    const versions = versionsOf(values, "version");
    const known = list(values, "device").length ? await call("devices.list", { ref: set.ref }) : {};
    const view = await call("set.view", { ref: set.ref });
    for (const position of positionals) {
      const target = parseTarget(position);
      const page = view.pages.find((p) => p.id === target.page);
      if (!pageOk(page)) throw notFoundError(page?.error ?? `Page "${target.page}" does not exist`);
      const rounds = target.round ? [target.round] : page.rounds.map((r) => r.id);
      const found: ResolvedRound[] = [];
      for (const round of rounds) {
        targets.push({ page: target.page, round });
        for (const version of versions.length ? versions : [null]) {
          const r = await resolved(set, target.page, round, version);
          found.push(r);
          // Any device can be asked for; the round's own definitions win.
          const deviceDefinitions = { ...known, ...r.deviceDefinitions };
          const variations = target.variation ? [target.variation] : list(values, "variation");
          for (const variation of variations.length ? variations : [undefined]) {
            for (const job of jobsFor(origin, set.ref, { ...r, deviceDefinitions }, version, { ...given({ variation, display: displayFrom(values) }), states: list(values, "state"), devices: list(values, "device").map(parseDeviceSlot), themes: themesOf(values) })) {
              const { width, height } = job;
              const label = version === null ? "live" : `v${version}`;
              const at = join(target.page, round);
              const view: View = values.chrome ? { url: chromeUrl(job, target.page, round, version), width: width + 400, height: height + 600, dpr: job.dpr, root: "[data-frame-root]" } : { url: job.url, width, height, dpr: job.dpr };
              const subject: Subject = {
                view,
                is: { mockup: `${target.page}/${round}`, variation: job.variation, state: job.state, device: slotName(job), theme: job.theme, version: versionName(version), display: job.display === "app" ? "full screen" : "in a browser" },
              };
              subjects.push(subject);
              jobs.push({ job, at, label });
              names.set(subject, join(at, job.variation, label, `${job.state}.${job.device}-${job.orientation}.${job.theme}${job.display === "app" ? ".app" : ""}`));
            }
          }
        }
      }
      const variation = list(values, "variation").find((v) => !found.some((r) => r.variations.some((x) => x.id === v)));
      checkStates(found, variation ? { ...target, variation } : target, list(values, "state"));
    }
  }
  if (!subjects.length) throw notFoundError("Nothing matches these options", ["The states chosen don't have that theme."]);

  if (values.sheet) {
    if (subjects.length > MAX_RENDERS) {
      const counts = SPLIT.map((k) => ({ k, values: one(subjects.map((s) => s.is[k]).filter(Boolean)) })).filter((d) => d.values.length > 1);
      throw usageError(`That is ${subjects.length} renders; a sheet takes ${MAX_RENDERS} at most`, [
        counts.map((c) => `${c.values.length} ${c.k}s`).join(" × "),
        "Choose with --state, --device, --theme or --variation:",
        ...counts.map((c) => `  ${c.k}: ${c.values.slice(0, 30).join(", ")}${c.values.length > 30 ? "…" : ""}`),
      ]);
    }
    const { shootSheets } = await import("./visual.ts");
    const { launchBrowser } = await import("./render.ts");
    const browser = await launchBrowser();
    try {
      const { sheets, notes } = await shootSheets(browser, inOrder(subjects), url ? outDir : join(outDir, targets[0]!.page, "sheets"), { ...options, region, ...(zoomed ? { maxScale: 2 } : {}) });
      log(`${plural(subjects.length, "render")} in ${plural(sheets.length, "image")}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
      emit({ sheets: sheets.map((s) => ({ ...s, tokens: imageTokens(s.width, s.height) })), notes }, () =>
        [
          ...sheets.flatMap((s) => [
            ...tellSheets([s]),
            ...s.renders.map((r) => `  - ${r.label} at ${boxText(r)}${r.viewport.width === r.area.width ? "" : ` (viewport ${r.viewport.width}×${r.viewport.height})`}${r.errors.length ? `, ${plural(r.errors.length, "error")}` : ""}`),
          ]),
          ...notes,
          ...tellErrors(sheets.flatMap((s) => s.renders)),
        ].join("\n"),
      );
    } finally {
      await browser.close();
    }
    return;
  }

  // One file each. An address and a part of a page go through the same renderer as sheets.
  if (url || zoomed || options.scale) {
    const { shootAreas } = await import("./visual.ts");
    const { launchBrowser } = await import("./render.ts");
    const suffix = "element" in region ? `.${str(values, "element")!.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "element"}` : "clip" in region ? `.${str(values, "clip")!.replaceAll(",", "-")}` : region.fullPage ? ".full" : "";
    const browser = await launchBrowser();
    try {
      const dpr = zoomed ? {} : { scale: options.scale ?? 2 };
      const { files, notes } = await shootAreas(browser, subjects.map((subject) => ({ subject, path: join(outDir, `${names.get(subject)}${suffix}.png`) })), region, { ...options, ...dpr });
      emit(
        files.map((f) => ({ path: f.path, ...f.subject.is, scale: f.scale, area: f.area, viewport: { width: f.subject.view.width, height: f.subject.view.height }, errors: f.errors })),
        () => [...files.map((f) => f.path), ...tellErrors(files.map((f) => ({ label: `${f.subject.is.device} · ${f.subject.is.theme}`, errors: f.errors })))].join("\n"),
      );
      for (const n of notes) log(n);
      log(`${plural(files.length, "image")}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
    } finally {
      await browser.close();
    }
    return;
  }
  const { shoot: files } = await import("./shoot.ts");
  const results: (Awaited<ReturnType<typeof files>>[number] & { label: string })[] = [];
  for (const group of one(jobs.map((j) => `${j.at}\n${j.label}`))) {
    const [at = "", label = ""] = group.split("\n");
    const [page = "", round = ""] = at.split(/[\\/]/);
    const version = label === "live" ? null : Number(label.slice(1));
    const mine = jobs.filter((j) => j.at === at && j.label === label).map((j) => j.job);
    const done = await files(mine, join(outDir, at), label, { fullPage: Boolean(values["full-page"]), ...(values.chrome ? { chromeUrl: (job) => chromeUrl(job, page, round, version) } : {}) });
    results.push(...done.map((r) => ({ ...r, label })));
  }
  log(`Shown on ${one(results.map(viewName)).join(", ")}`);
  if (results.length > 2) log(`${results.length} images, ${((Date.now() - started) / 1000).toFixed(1)} s. --sheet puts them in one, with captions.`);
  emit(results.map(({ path, variation, state, device, orientation, theme, display, width, height, label }) => ({ path, variation, state, device, orientation, theme, display, viewport: { width, height }, source: label })), () => results.map((r) => r.path).join("\n"));
}

// Reports of diff and check ---------------------------------------------------

const viewLabel = (is: Record<string, string>, varying: string[]) => varying.map((k) => is[k]).filter(Boolean).join(" · ");
const MAX_LINES = 30;

const whereText = (f: MergedFinding, views: ViewResult[]) => whereOf(f.views.map((v) => views[v.view]!.is), views.filter((v) => v.status !== "not-compared"));

/** Where something was seen, said only when that isn't everywhere. */
export function whereOf(at: Record<string, string>[], compared: { is: Record<string, string> }[]): string {
  if (at.length === compared.length) return "";
  // Whole devices, states or themes read better than a list of views.
  for (const k of ["state", "device", "theme"]) {
    const values = one(at.map((is) => is[k]!));
    if (values.length <= 3 && compared.filter((v) => values.includes(v.is[k]!)).length === at.length) return ` [${values.join(", ")}]`;
  }
  const of = (k: string) => one(at.map((is) => is[k]!));
  const named = ["state", "device", "theme"].filter((k) => one(compared.map((v) => v.is[k])).length > of(k).length && of(k).length <= 3).map((k) => of(k).join(", "));
  return ` [${[...named, `${at.length} of ${compared.length} views`].join("; ")}]`;
}

function tellFindings(findings: MergedFinding[], views: ViewResult[]): string[] {
  const line = (f: MergedFinding) => `${f.what}: ${f.change}${f.count > 1 && !["content", "follows", "missing", "extra"].includes(f.kind) ? ` (${f.count} elements)` : ""}${f.varies ? " (other values on other devices or themes)" : ""}${f.inView ? "" : " (out of view until scrolled)"}${whereText(f, views)}`;
  const main = findings.filter((f) => f.kind !== "content" && f.kind !== "follows");
  const lines = main.slice(0, MAX_LINES).map((f) => `${String(f.id).padStart(3)}. ${line(f)}`);
  if (main.length > MAX_LINES) lines.push(`     and ${main.length - MAX_LINES} more, all in --json`);
  const group = (kind: string, title: string, max: number) => {
    const list = findings.filter((f) => f.kind === kind);
    if (list.length) lines.push(title, ...list.slice(0, max).map((f) => `   - ${line(f)}`), ...(list.length > max ? [`     and ${list.length - max} more in --json`] : []));
  };
  group("content", "Probably other data, not design:", 6);
  group("follows", "Moved only because of the above:", 5);
  return lines;
}

const jsonOf = (r: ComparisonResult) => ({
  views: r.views.map(({ findings, ...v }) => ({ ...v, differences: r.findings.filter((f) => f.views.some((x) => r.views[x.view]!.findings === findings)).map((f) => f.id) })),
  findings: r.findings.map((f) => ({ ...f, views: f.views.map((v) => ({ ...v, is: r.views[v.view]!.is })) })),
  sheets: r.sheets.map((s) => ({ ...s, tokens: imageTokens(s.width, s.height) })),
  notes: r.notes,
});

const compareOptions = { ignore: many, tolerance: text, "all-views": flag } as const;

// diff ------------------------------------------------------------------------

async function diff(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { ...pickOptions, ...sheetOptions, ...compareOptions, from: text, to: text });
  const started = Date.now();
  const [first, second = first] = positionals.map(parseTarget);
  if (!first?.round || !second?.round || positionals.length > 2 || (positionals.length === 2 && (!first.variation || !second.variation))) {
    throw usageError("Usage: mockups diff <page>/<round>[/<variation>] [--from <n|live>] [--to <n|live>]", ["Or two variations: mockups diff <page>/<round>/<variation> <page>/<round>/<variation>"]);
  }
  const set = await currentSet(values);
  const files = new MockupSet(set.dir);
  const two = positionals.length === 2;
  const versionsAt = async (t: Target) => (await files.loadFeedback(t.page, t.round!))?.value.presentations.map((p) => p.version) ?? [];
  const presented = await versionsAt(first);
  const [from, to] = [str(values, "from"), str(values, "to")];
  if (!two && !from && !presented.length) throw notFoundError(`${first.page}/${first.round} was never presented, so there is no version to compare with`, ["Compare two variations instead, or present it first."]);
  const a = from ? parseVersion(from, "from") : two ? null : presented.at(-1)!;
  const b = to ? parseVersion(to, "to") : null;
  if (!two && a === b) throw usageError(`Both sides are ${versionName(a)}`);
  const [ra, rb] = await Promise.all([resolved(set, first.page, first.round, a), resolved(set, second.page, second.round!, b)]);
  if (two) for (const [r, t] of [[ra, first], [rb, second]] as const) checkStates([r], t, []);
  else if (first.variation && ![...ra.variations, ...rb.variations].some((v) => v.id === first.variation)) checkStates([ra, rb], first, []);

  const name = two ? `${positionals[0]} ${versionName(a)} → ${positionals[1]} ${versionName(b)}` : `${positionals[0]}: ${versionName(a)} → ${versionName(b)}`;
  const changes: FileChanges = two ? { added: [], removed: [], changed: [] } : await fileChanges(files, first.page, first.round, a, b);
  const manifest = two ? [] : manifestChanges(ra, rb, first.variation);

  const known = await call("devices.list", { ref: set.ref });
  const origin = await setOrigin(set.ref);
  const { jobsFor } = await import("./shoot.ts");
  const states = list(values, "state");
  checkStates([ra, rb], two || !first.variation ? { page: first.page, round: first.round } : first, states);
  const filter = { ...given({ display: displayFrom(values) }), states, devices: list(values, "device").map(parseDeviceSlot), themes: themesOf(values) };
  // Both sides on the newer definition of each device, or a browser bar that was corrected would count as a change of design.
  const deviceDefinitions = { ...known, ...ra.deviceDefinitions, ...rb.deviceDefinitions };
  const jobs = (r: ResolvedRound, version: number | null, variation?: string) => jobsFor(origin, set.ref, { ...r, deviceDefinitions }, version, { ...filter, ...given({ variation }) });
  const key = (j: FrameJob) => [two ? "" : j.variation, j.state, j.device, j.orientation, j.theme].join("|");
  const [ja, jb] = [jobs(ra, a, first.variation), jobs(rb, b, second.variation)];
  // Two variations with one state each are compared whatever those are called.
  const single = two && one(ja.map((j) => j.state)).length === 1 && one(jb.map((j) => j.state)).length === 1;
  const other = new Map(jb.map((j) => [single ? key({ ...j, state: "" }) : key(j), j]));
  const display = displayFrom(values) ?? rb.display ?? DEFAULT_DISPLAY;
  for (const slot of filter.devices.length ? [] : rb.devices) {
    const [was, is] = [ra, rb].map((r) => r.deviceDefinitions[slot.device] && pageArea(r.deviceDefinitions[slot.device]!, slot.orientation, display)?.page);
    if (was && is && (was.width !== is.width || was.height !== is.height)) manifest.push(`${slotName(slot)}: the page was ${was.width}×${was.height} in ${versionName(a)} and is ${is.width}×${is.height}; both are compared at ${is.width}×${is.height}`);
  }
  const pairs = ja.flatMap((j) => {
    const match = other.get(single ? key({ ...j, state: "" }) : key(j));
    return match ? [{ a: j, b: match }] : [];
  });
  if (two && !pairs.length) throw notFoundError("These variations have no state in common", [`${first.variation}: ${one(ja.map((j) => j.state)).join(", ")}`, `${second.variation}: ${one(jb.map((j) => j.state)).join(", ")}`]);
  // Nothing that a variation can load has changed: it looks the same, and needs no browser.
  const anyFile = changes.added.length + changes.removed.length + changes.changed.length > 0;
  const might = pairs.filter((p) => two || (anyFile && (touches(changes, ra, p.a.variation) || touches(changes, rb, p.a.variation))) || p.a.url.split("?")[1] !== p.b.url.split("?")[1] || p.a.width !== p.b.width || p.a.height !== p.b.height || ra.variations.find((v) => v.id === p.a.variation)?.file !== rb.variations.find((v) => v.id === p.a.variation)?.file);
  if (might.length > MAX_PAIRS) {
    throw usageError(`That is ${might.length} pairs of renders; choose fewer with a variation, --state, --device or --theme`, [`States: ${one(might.map((p) => p.a.state)).join(", ")}`]);
  }

  const isOf = (j: FrameJob): Record<string, string> => ({ mockup: two ? `${first.page}/${first.round}` : `${first.page}/${first.round}`, ...(two ? {} : { variation: j.variation }), state: j.state, device: slotName(j), theme: j.theme, ...(j.display === "app" ? { display: "full screen" } : {}) });
  let result: ComparisonResult = { views: [], findings: [], sheets: [], notes: [] };
  if (might.length) {
    const { compareViews } = await import("./visual.ts");
    const { launchBrowser } = await import("./render.ts");
    const browser = await launchBrowser();
    try {
      const view = ({ url, width, height, dpr }: FrameJob): View => ({ url, width, height, dpr });
      result = await compareViews(browser, might.map((p): PairInput => ({ is: isOf(p.a), a: view(p.a), b: view(p.b) })), {
        sides: two ? [`${first.variation} ${versionName(a)}`, `${second.variation} ${versionName(b)}`] : [`before: ${versionName(a)}`, `after: ${versionName(b)}`],
        sameMarkup: !two,
        tolerance: number(values, "tolerance", 0, 100) ?? (two ? 3 : 1),
        ignore: list(values, "ignore"),
        outDir: str(values, "out") ? resolve(str(values, "out")!) : join(set.dir, ".mockups", "shots", first.page, "diff"),
        sheet: sheetFrom(values),
        allViews: Boolean(values["all-views"]),
        name: `diff ${name}`,
        shared: "",
      });
    } finally {
      await browser.close();
    }
  }
  const different = result.views.filter((v) => v.status === "different");
  const states_ = (list: string[]) => one(list).join(", ");
  const changedStates = different.map((v) => stateName(v.is, two || ra.variations.length === 1));
  const allStates = pairs.map((p) => stateName(isOf(p.a), two || ra.variations.length === 1));
  const unchanged = one(allStates).filter((s) => !changedStates.includes(s));
  log(`${plural(pairs.length, "view")} compared, ${pairs.length - might.length} without rendering because no file they use changed, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  emit({ from: versionName(a), to: versionName(b), different: Boolean(different.length || manifest.length || anyFile), manifest, files: changes, unchanged, ...jsonOf(result) }, () => {
    const lines = [name];
    if (manifest.length) lines.push("Round:", ...manifest.map((m) => `  ${m}`));
    const fileList = (what: string, f: string[]) => (f.length ? [`  ${what}: ${f.slice(0, 12).join(", ")}${f.length > 12 ? ` and ${f.length - 12} more` : ""}`] : []);
    if (anyFile) lines.push("Files:", ...fileList("added", changes.added), ...fileList("removed", changes.removed), ...fileList("changed", changes.changed));
    if (!different.length) {
      lines.push(!manifest.length && !anyFile && !two ? "No differences: the round and its files are the same." : `No visible differences in ${plural(pairs.length, "view")} (${plural(one(allStates).length, "state")}).`);
      if (!two && !anyFile && b === null && presented.length > 1 && !from) lines.push(`To see what changed before that: mockups diff ${positionals[0]} --from ${presented.at(-2)} --to ${presented.at(-1)}`);
    } else {
      lines.push(`Different in ${plural(different.length, "view")} of ${pairs.length}: ${states_(changedStates)}`);
      if (unchanged.length) lines.push(`Look the same: ${unchanged.join(", ")}`);
      lines.push("What changed (the numbers are on the image):", ...tellFindings(result.findings, result.views), ...tellSheets(result.sheets));
      lines.push(...shownNote(result, different.length));
    }
    lines.push(...result.notes, ...tellErrors(result.views.flatMap((v) => [{ label: `${v.is.state} · ${v.is.device}`, errors: one([...v.errors.a, ...v.errors.b]) }])));
    return lines.join("\n");
  });
}
const stateName = (is: Record<string, string>, short: boolean) => (short ? is.state! : `${is.variation}: ${is.state}`);

function shownNote(result: ComparisonResult, different: number): string[] {
  const shown = one(result.sheets.flatMap((s) => s.renders.map((r) => `${r.is.variation}|${r.is.state}|${r.is.device}|${r.is.theme}`))).length;
  return shown && shown < different ? [`The image shows ${shown} of ${different} views, enough for every number. --all-views shows them all.`] : [];
}

/** A line for each state and device, with themes together, and one for a whole state when all of it is fine. */
function tellViews(result: ComparisonResult): string[] {
  const lines: string[] = [];
  const count = (x: ViewResult) => result.findings.filter((f) => !["content", "follows"].includes(f.kind) && f.views.some((w) => result.views[w.view] === x)).length;
  for (const state of one(result.views.map((x) => x.is.state!))) {
    const views = result.views.filter((x) => x.is.state === state);
    const clean = views.every((x) => x.status !== "not-compared" && !count(x) && !x.landed && (!x.elements || x.elements.found === x.elements.total));
    if (clean) {
      lines.push(`${state}: no differences in what was compared, on ${one(views.map((x) => x.is.device)).join(", ")} (${one(views.map((x) => x.is.theme)).join(", ")})${views.every((x) => x.elements) ? "; every mockup element found" : "; pixels only"}`);
      continue;
    }
    const said = new Map<string, string[]>();
    for (const x of views) {
      const n = count(x);
      const found = x.elements ? `, ${x.elements.found} of ${x.elements.total} mockup elements found${x.elements.other > x.elements.found ? `, ${x.elements.other - x.elements.found} more in the build` : ""}` : ", pixels only";
      const text = `${x.status === "not-compared" ? "not compared, see below" : `${n ? plural(n, "difference") : "no differences in what was compared"}${found}`}${x.landed ? `\n  The address led to ${x.landed}. Signed-in pages need --storage-state.` : ""}`;
      const key = `${x.is.device}\n${text}`;
      said.set(key, [...(said.get(key) ?? []), x.is.theme!]);
    }
    for (const [key, themes] of said) {
      const [device, ...text] = key.split("\n");
      lines.push(`${state} · ${device} · ${themes.join(", ")}: ${text.join("\n")}`);
    }
  }
  return lines;
}

// check -----------------------------------------------------------------------

async function check(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { ...pickOptions, ...pageOptions, ...sheetOptions, ...compareOptions, version: text, map: many, image: text });
  const started = Date.now();
  const target = parseTarget(positionals[0]);
  if (target.round && !target.variation) throw usageError("Give a page, or one variation: <page>/<round>/<variation>");
  const [url, image] = [str(values, "url"), str(values, "image")];
  if (Boolean(url) === Boolean(image)) throw usageError("Give the build: --url <address>, or --image <file> when there is no address", ["For example: mockups check dashboard --url http://localhost:3000/dashboard"]);
  await checkStorageState(values);
  const set = await currentSet(values);
  const page = (await call("set.view", { ref: set.ref })).pages.find((p) => p.id === target.page);
  if (!pageOk(page)) throw notFoundError(page?.error ?? `Page "${target.page}" does not exist`);
  const approved = page.approved;
  if (!target.round && !approved) {
    throw notFoundError(`${target.page} has no approved mockup`, ["Name the variation to compare with: mockups check <page>/<round>/<variation> …", `Rounds: ${page.rounds.map((r) => r.id).join(", ") || "none"}`]);
  }
  const round = target.round ?? approved!.round;
  const variation = target.variation ?? approved!.variation;
  const isApproved = approved?.round === round && approved.variation === variation;
  const wanted = str(values, "version");
  const last = (await new MockupSet(set.dir).loadFeedback(target.page, round))?.value.presentations.at(-1)?.version ?? null;
  const version = wanted ? parseVersion(wanted, "version") : isApproved ? approved.version : last;
  const standing = isApproved && version === approved.version ? "approved" : approved ? "not the approved one" : "nothing is approved yet";
  const r = await resolved(set, target.page, round, version);
  checkStates([r], { page: target.page, round, variation }, [...list(values, "state"), ...list(values, "map").map((m) => m.split("=")[0]!)]);
  const v = r.variations.find((x) => x.id === variation)!;

  // Which address shows which state.
  const base = url ? parseAddress(url) : "";
  const addresses = new Map<string, string>();
  for (const m of list(values, "map")) {
    const [state = "", ...rest] = m.split("=");
    if (!rest.length) throw usageError(`--map must be <state>=<address>, got "${m}"`);
    if (!base) throw usageError("--map needs --url");
    addresses.set(state, parseAddress(rest.join("="), base));
  }
  const asked = list(values, "state");
  const every = /\{(state|query)\}/.test(base);
  const candidates = asked.length ? asked : v.states.map((s) => s.id);
  if (every) for (const s of candidates) if (!addresses.has(s)) addresses.set(s, base);
  if (!every) {
    // One address shows one state: the one asked for, or else the one the page opens with.
    const main = candidates.find((s) => !addresses.has(s) && (asked.length || s === (isApproved && approved.state ? approved.state : v.states[0]!.id)));
    if (main) addresses.set(main, base);
  }
  const states = candidates.filter((s) => addresses.has(s));
  const without = v.states.map((s) => s.id).filter((s) => !states.includes(s));

  const known = await call("devices.list", { ref: set.ref });
  const { jobsFor } = await import("./shoot.ts");
  const jobs = jobsFor(await setOrigin(set.ref), set.ref, { ...r, deviceDefinitions: { ...known, ...r.deviceDefinitions } }, version, { ...given({ display: displayFrom(values) }), variation, states, devices: list(values, "device").map(parseDeviceSlot), themes: themesOf(values) });
  if (!jobs.length) throw notFoundError("Nothing matches these options");
  if (image && jobs.length > 1) {
    throw usageError("An image shows one state on one device in one theme", [`Say which with --state, --device and --theme. States: ${v.states.map((s) => s.id).join(", ")}`]);
  }
  if (jobs.length > MAX_PAIRS) throw usageError(`That is ${jobs.length} renders of each side; choose fewer with --state, --device or --theme`);
  const picture = image ? await readFile(resolve(image)).catch(() => Promise.reject(notFoundError(`Can't read ${image}`))) : null;
  const definitions = { ...known, ...r.deviceDefinitions };
  const inputs = jobs.map((j): PairInput => {
    const state = v.states.find((s) => s.id === j.state)!;
    const is = { mockup: `${target.page}/${round}/${variation}`, state: j.state, device: slotName(j), theme: j.theme, ...(j.display === "app" ? { display: "full screen" } : {}) };
    const a: View = { url: j.url, width: j.width, height: j.height, dpr: j.dpr };
    if (picture) return { is, a, b: { image: picture } };
    const { display: _shown, ...b } = externalView(addresses.get(j.state)!, definitions[j.device]!, { device: j.device, orientation: j.orientation }, j.theme, j.display, values, state);
    return { is, a, b };
  });

  const { compareViews } = await import("./visual.ts");
  const { launchBrowser } = await import("./render.ts");
  const browser = await launchBrowser();
  let result: ComparisonResult;
  const tolerance = number(values, "tolerance", 0, 100) ?? 4;
  try {
    result = await compareViews(browser, inputs, {
      sides: [`mockup ${versionName(version)}`, "build"],
      sameMarkup: false,
      tolerance,
      ignore: list(values, "ignore"),
      outDir: str(values, "out") ? resolve(str(values, "out")!) : join(set.dir, ".mockups", "shots", target.page, "check"),
      sheet: sheetFrom(values),
      allViews: Boolean(values["all-views"]),
      name: `check ${target.page} ${round} ${variation}`,
      shared: "",
    });
  } catch (err) {
    if (picture && /decoded|InvalidState/i.test((err as Error).message)) throw usageError(`${image} isn't an image that can be read`);
    throw err;
  } finally {
    await browser.close();
  }

  const compared = result.views.filter((x) => x.status !== "not-compared");
  // What this can't know, said every time: silence would read as a match.
  const gaps: string[] = [];
  if (without.length) gaps.push(`${plural(without.length, "state")}: ${without.join(", ")}. ${picture ? "Each needs its own image." : "They have no address: add --map <state>=<address>, or {state} or {query} in --url."}`);
  for (const x of result.views.filter((x) => x.status === "not-compared")) gaps.push(`${viewLabel(x.is, ["state", "device", "theme"])}: ${x.reason}`);
  if (picture) gaps.push("Elements, text, fonts and sizes: an image has only pixels, so the list says where to look, not what is wrong.");
  const things = new Map<string, number>();
  for (const x of compared) for (const side of ["a", "b"] as const) for (const [what, n] of Object.entries(x.notCompared[side])) things.set(what, Math.max(things.get(what) ?? 0, n));
  if (things.size) gaps.push(`What is inside: ${[...things].map(([what, n]) => plural(n, what)).join(", ")}. Only place, size and large differences in colour are.`);
  if (!picture) gaps.push("Icons and images by what they draw: only place, size, colour and large differences.", "Hover, focus, motion, and content that needs scrolling inside a panel to load.");
  const ignored = Math.max(0, ...compared.map((x) => x.ignored));
  if (ignored) gaps.push(`${plural(ignored, "element")} left out with --ignore.`);
  const against = `${target.page}/${round}/${variation} ${versionName(version)} (${standing})`;
  log(`${plural(inputs.length, "view")} compared, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  emit({ mockup: { page: target.page, round, variation, version, approved: standing === "approved" }, build: url ? base : resolve(image!), tolerance, statesNotCompared: without, notCompared: gaps, ...jsonOf(result) }, () => {
    const lines = [`Mockup ${against}`, `Build  ${url ? base : image}`, `Differences up to ${tolerance}px are ignored (--tolerance).`, ""];
    lines.push(...tellViews(result));
    if (result.findings.length) lines.push("", ...(result.findings.some((f) => f.kind !== "content" && f.kind !== "follows") ? ["Differences, most important first (the numbers are on the image):"] : []), ...tellFindings(result.findings, result.views));
    if (result.sheets.length) lines.push("", ...tellSheets(result.sheets), ...shownNote(result, result.views.filter((x) => x.status === "different").length));
    lines.push(...result.notes, "", "Not compared:", ...gaps.map((g) => `  - ${g}`));
    lines.push(...tellErrors(result.views.map((x) => ({ label: viewLabel(x.is, ["state", "device", "theme"]), errors: x.errors.b }))));
    return lines.join("\n");
  });
  if (!compared.length) throw new MockupsError(1, "Nothing could be compared");
}

export const visualCommands: Commands = { shoot, diff, check };
