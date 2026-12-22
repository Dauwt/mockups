/** `mockups a11y` (CONTRACT.md §9): what a person with a disability would run into. Advice, never a gate. */
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { A11Y_CHECKS, type A11yCheck, type A11yFinding } from "../core/a11y.ts";
import { notFoundError, usageError } from "../core/errors.ts";
import { parseDeviceSlot } from "../core/ops.ts";
import type { Device } from "../core/schema.ts";
import { imageTokens } from "../core/sheet.ts";
import { pageOk } from "../core/views.ts";
import type { A11yResult, A11ySubject } from "./a11y.ts";
import { displayFrom, emit, flag, given, list, log, many, oneOf, parse, plural, str, text, themesOf, type Values } from "./args.ts";
import { call, currentSet, parseTarget, type OpenSet } from "./client.ts";
import { setOrigin } from "./commands-design.ts";
import { checkStates, checkStorageState, one, pageOptions, parseVersion, pickOptions, resolved, sheetFrom, sheetOptions, slotName, tellErrors, tellSheets, urlSubjects, versionName, whereOf } from "./commands-visual.ts";
import type { Commands } from "./index.ts";
import type { Subject } from "./visual.ts";

const MAX_VIEWS = 160;
const MAX_LINES = 25;

/** Which checks run: all but the ones the set or this run turns off, or exactly the ones asked for. */
function checksFrom(values: Values, off: readonly A11yCheck[]): { checks: A11yCheck[]; colour: boolean; offForSet: A11yCheck[] } {
  const colour = Boolean(values.colour);
  // Nobody hears about the colour option who didn't use it.
  const known = colour ? ([...A11Y_CHECKS, "colour"] as const) : A11Y_CHECKS;
  const read = (key: string) => list(values, key).flatMap((v) => v.split(",")).map((v) => oneOf<string>(v, known, `--${key}`));
  const [only, skip] = [read("only"), read("skip")];
  if (only.length && skip.length) throw usageError("Use --only or --skip, not both");
  const checks = A11Y_CHECKS.filter((c) => (only.length ? only.includes(c) : !skip.includes(c) && !off.includes(c)));
  if (!checks.length && !colour) throw usageError("Every check is turned off", ["`--only <check>` runs one anyway."]);
  return { checks, colour: colour && !skip.includes("colour"), offForSet: only.length ? [] : off.filter((c) => !skip.includes(c)) };
}

const TOUCH = new Set<Device["kind"]>(["phone", "tablet"]);

async function a11y(args: string[]): Promise<void> {
  const { values, positionals } = parse(args, { ...pickOptions, ...pageOptions, ...sheetOptions, version: text, skip: many, only: many, colour: flag });
  const started = Date.now();
  const url = str(values, "url");
  if (url ? positionals.length : positionals.length !== 1) throw usageError("Give one page, round or variation, or --url <address>", ["For example: mockups a11y dashboard/r2", "Or a page of a running app: mockups a11y --url http://localhost:3000/ --device ipad-10:landscape"]);
  if (!url && (values["wait-for"] || values["storage-state"])) throw usageError("--wait-for and --storage-state are for --url");
  checksFrom(values, []); // A wrong name fails before anything opens.
  await checkStorageState(values);
  const sheet = sheetFrom(values);

  const found: (Subject & { device: Device })[] = [];
  let set: OpenSet | null;
  let title: string;
  let outDir = join(tmpdir(), "mockups-shots", "a11y");
  if (url) {
    const given = await urlSubjects(values);
    found.push(...given.subjects);
    set = given.set;
    title = found[0]!.is.mockup!;
  } else {
    const target = parseTarget(positionals[0]);
    set = await currentSet(values);
    const page = (await call("set.view", { ref: set.ref })).pages.find((p) => p.id === target.page);
    if (!pageOk(page)) throw notFoundError(page?.error ?? `Page "${target.page}" does not exist`);
    const round = target.round ?? page.rounds.at(-1)?.id;
    if (!round) throw notFoundError(`${target.page} has no rounds yet`);
    // Of a page, what counts: its newest round, and the approved proposal when that is where it is.
    const variation = target.variation ?? (!target.round && page.approved?.round === round ? page.approved.variation : undefined);
    const wanted = str(values, "version");
    const version = wanted ? parseVersion(wanted, "version") : null;
    const [r, known, origin] = [await resolved(set, target.page, round, version), await call("devices.list", { ref: set.ref }), await setOrigin(set.ref)];
    checkStates([r], { page: target.page, round, ...given({ variation }) }, list(values, "state"));
    const deviceDefinitions = { ...known, ...r.deviceDefinitions };
    const { jobsFor } = await import("./shoot.ts");
    for (const j of jobsFor(origin, set.ref, { ...r, deviceDefinitions }, version, { ...given({ variation, display: displayFrom(values) }), states: list(values, "state"), devices: list(values, "device").map(parseDeviceSlot), themes: themesOf(values) })) {
      found.push({ view: { url: j.url, width: j.width, height: j.height, dpr: j.dpr }, device: deviceDefinitions[j.device]!, is: { ...(r.variations.length > 1 && !variation ? { variation: j.variation } : {}), state: j.state, device: slotName(j), theme: j.theme } });
    }
    title = `${[target.page, round, variation].filter(Boolean).join("/")}, ${versionName(version)}`;
    outDir = join(set.dir, ".mockups", "shots", target.page, "a11y");
  }
  if (str(values, "out")) outDir = resolve(str(values, "out")!);
  if (!found.length) throw notFoundError("Nothing matches these options");
  if (found.length > MAX_VIEWS) {
    const kinds = ["variation", "state", "device", "theme"].map((k) => ({ k, values: one(found.map((f) => f.is[k]).filter(Boolean)) })).filter((d) => d.values.length > 1);
    throw usageError(`That is ${found.length} views; choose ${MAX_VIEWS} at most with a variation, --state, --device or --theme`, kinds.map((d) => `  ${d.k}: ${d.values.slice(0, 30).join(", ")}`));
  }
  const manifest = set ? (await call("set.view", { ref: set.ref })).manifest : null;
  const { checks, colour, offForSet } = checksFrom(values, manifest?.a11y?.skip ?? []);
  const theme = found[0]!.is.theme;
  const first = (f: Subject) => !found.some((g) => g.is.theme === theme && Object.entries(f.is).every(([k, v]) => k === "theme" || g.is[k] === v)) || f.is.theme === theme;
  const subjects = found.map(({ device, ...f }): A11ySubject => ({ ...f, touch: TOUCH.has(device.kind), whole: first(f) }));

  const { checkA11y } = await import("./a11y.ts");
  const { launchBrowser } = await import("./render.ts");
  const browser = await launchBrowser();
  let result: A11yResult;
  try {
    result = await checkA11y(browser, subjects, { checks, colour, outDir, name: `a11y ${title}`, sheet });
  } finally {
    await browser.close();
  }
  log(`${plural(subjects.length, "view")}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  const withTokens = (sheets: A11yResult["sheets"]) => sheets.map((s) => ({ ...s, tokens: imageTokens(s.width, s.height) }));
  const findings = result.findings.map((f) => ({ ...f, views: f.views.map((v) => ({ is: result.views[v.view]!.is, rects: v.rects })) }));
  emit({ checked: title, checks: [...checks, ...(colour ? ["colour"] : [])], offForSet, views: result.views, findings, sheets: withTokens(result.sheets), ...(colour ? { vision: withTokens(result.vision) } : {}), unsure: result.unsure, leftOut: result.leftOut, notes: result.notes }, () => {
    const shared = ["device", "theme"].map((k) => one(subjects.map((s) => s.is[k])).join(", "));
    const states = one(subjects.map((s) => s.is.state).filter(Boolean));
    const ran = [...checks.filter((c) => result.views.some((v) => v.ran.includes(c))), ...(colour ? ["colour"] : [])];
    const lines = [`${title} on ${shared.join("; ")}${states.length ? ` (${states.length > 4 ? plural(states.length, "state") : states.join(", ")})` : ""}`];
    if (result.findings.length) lines.push("Problems, most important first (the numbers are on the image):", ...tellFindings(result));
    else if (ran.length) lines.push(`Nothing found by these checks: ${ran.join(", ")}.`);
    if (result.sheets.length) lines.push(...tellSheets(result.sheets));
    if (result.vision.length) lines.push("How it looks to people who see fewer colours:", ...tellSheets(result.vision));
    lines.push(...result.notes);
    if (checks.includes("targets") && !ran.includes("targets")) lines.push("Targets weren't checked: none of these devices is a phone or tablet.");
    if (offForSet.length) lines.push(`Turned off for this set: ${offForSet.join(", ")}.`);
    lines.push(...tellErrors(result.views.map((v) => ({ label: Object.values(v.is).join(" · "), errors: v.errors }))));
    lines.push(`Couldn't judge: ${[...result.unsure, "whether names and texts make sense", "what only appears after a click", "motion"].join("; ")}.`);
    return lines.join("\n");
  });
}

function tellFindings(result: A11yResult): string[] {
  const seen = (f: A11yFinding) => result.sheets.length > 0 && f.views.some((v) => v.rects.length);
  const line = (f: A11yFinding) => {
    const names = one(f.elements.map((e) => e.name).filter(Boolean));
    const shown = names.slice(0, 3).map((n) => JSON.stringify(n.length > 32 ? `${n.slice(0, 31)}…` : n)).join(", ");
    const more = f.elements.length - Math.min(3, names.length);
    const at = f.views.map((v) => result.views[v.view]!.is);
    const where = whereOf(at, result.views.filter((v) => v.ran.includes(f.check) && Boolean(v.is.text) === Boolean(at[0]!.text)));
    const selectors = one(f.elements.map((e) => e.selector));
    return [
      `${String(f.id).padStart(3)}. ${f.problem}${f.varies ? " (the worst; others differ)" : ""}${where}${seen(f) ? "" : " (not on the image)"}`,
      `     ${shown}${shown && more > 0 ? ` and ${more} more` : ""}${shown ? " · " : ""}${selectors.slice(0, 3).join(", ")}${selectors.length > 3 ? "…" : ""}`,
      `     Fix: ${f.fix}`,
    ];
  };
  return [...result.findings.slice(0, MAX_LINES).flatMap(line), ...(result.findings.length > MAX_LINES ? [`     and ${result.findings.length - MAX_LINES} more, all in --json`] : [])];
}

export const a11yCommands: Commands = { a11y };
