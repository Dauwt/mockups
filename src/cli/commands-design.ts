/** Commands of the design loop: pages, rounds, variations, review and screenshots. */
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DEFAULT_DISPLAY, pageArea } from "../core/display.ts";
import { EXIT, MockupsError, notFoundError, usageError } from "../core/errors.ts";
import { applySets, errorsOf, formatProblem, parseDeviceSlot } from "../core/ops.ts";
import type { Device, Display, Orientation, Variation } from "../core/schema.ts";
import { parseSize } from "../core/sheet.ts";
import { contentOrigin, devicesParam, paths } from "../core/urls.ts";
import { pageOk } from "../core/views.ts";
import { openInBrowser } from "../server/notify.ts";
import type { RpcOutput } from "../server/rpc.ts";
import { displayFrom, emit, flag, given, int, isJson, list, log, many, oneOf, out, parse, required, str, text, themesOf, type Values } from "./args.ts";
import { call, callPatiently, currentSet, ensureApp, parsePage, parseRound, parseTarget, parseVariation, type OpenSet, type Target } from "./client.ts";
import { appStatus } from "./commands-app.ts";
import type { Commands } from "./index.ts";

const urlOptions = { version: text, state: text, device: many, theme: many, comment: text } as const;

async function urlFor(set: OpenSet, target: Target | null, v: Values): Promise<string> {
  const number = int(v, "comment");
  if (number !== undefined) {
    if (!target?.round) throw usageError("--comment needs a round", ["Use `mockups url <page>/<round> --comment <n>`."]);
    // The comment says where it is, so anything else would only lead away from it.
    if (str(v, "state") || list(v, "device").length || list(v, "theme").length) throw usageError("--comment can't be combined with --state, --device or --theme");
    return (await call("round.comment", { ref: set.ref, page: target.page, round: target.round, number, ...given({ version: int(v, "version") }) })).url;
  }
  const { url: base } = await ensureApp();
  const url = new URL(target ? paths.target(set.ref, target.page, target.round, target.variation) : paths.set(set.ref), base);
  for (const key of ["version", "state"]) {
    const value = str(v, key);
    if (value) url.searchParams.set(key, value);
  }
  const devices = list(v, "device").map(parseDeviceSlot);
  if (devices.length) url.searchParams.set("devices", devicesParam(devices));
  const theme = themesOf(v)[0];
  if (theme) url.searchParams.set("theme", theme);
  return url.href;
}

async function roundText(values: Values) {
  const brief = str(values, "brief-file");
  const questions = str(values, "questions-file");
  let parsed: unknown;
  if (questions) {
    try {
      parsed = JSON.parse(await readFile(resolve(questions), "utf8"));
    } catch (err) {
      throw usageError(`${questions} is not valid JSON`, [(err as Error).message]);
    }
  }
  return { ...(brief ? { brief: await readFile(resolve(brief), "utf8") } : {}), ...(parsed !== undefined ? { questions: parsed as never } : {}) };
}

const pictureOptions = { sheet: flag, size: text, out: text } as const;
function checkPicture(values: Values): void {
  if (!values.sheet && (values.size || values.out)) throw usageError("--size and --out are for --sheet");
  parseSize(str(values, "size"));
}

const PICTURE_MS = 60_000;
/** Prints an answer, with its comments on a picture when asked. The answer is printed whatever happens to the picture. */
async function tellFeedback(set: OpenSet, target: { page: string; round: string }, { presentation, markdown }: RpcOutput<"round.feedback">, values: Values): Promise<void> {
  if (!values.sheet) return isJson() ? emit(presentation, () => "") : out(markdown);
  const comments = presentation.comments ?? [];
  if (!isJson()) out(markdown.trimEnd()); // First, whatever the picture takes.
  let lines: string[];
  let picture: object;
  try {
    const { commentSheet, commentSheetLines } = await import("./comment-sheet.ts");
    const round = await call("round.resolved", { ref: set.ref, ...target, version: presentation.version });
    const { within } = await import("./render.ts");
    const made = await within(PICTURE_MS, commentSheet(set, comments.length ? await setOrigin(set.ref) : "", round, presentation.version, comments, values));
    if (!made) throw new Error(`it took longer than ${PICTURE_MS / 1000} s`);
    lines = commentSheetLines(made, comments.length > 0);
    picture = made;
  } catch (err) {
    lines = [`The picture of the comments couldn't be made: ${(err as Error).message.split("\n")[0]}`];
    picture = { sheets: [], notDrawn: [], notes: lines };
  }
  if (isJson()) return emit({ ...presentation, commentSheet: picture }, () => "");
  out(`\n${lines.join("\n")}`);
}

const PAGE_STATUS = ["exploring", "converging", "implemented"] as const;
async function pageStatus(page: string | undefined, status: string | undefined, values: Values) {
  if (status === "approved") throw usageError("Use `mockups approve` to approve a page");
  const { ref } = await currentSet(values);
  const result = await call("page.status", { ref, page: parsePage(page), status: oneOf(status, PAGE_STATUS, "Status") });
  emit(result, () => `${page} is now ${result.status}.`);
}

export const designCommands: Commands = {
  async url(args) {
    const { values, positionals } = parse(args, urlOptions);
    const url = await urlFor(await currentSet(values), positionals[0] ? parseTarget(positionals[0]) : null, values);
    emit({ url }, () => url);
  },

  async open(args) {
    const { values, positionals } = parse(args, { ...urlOptions, home: flag });
    const url = values.home ? (await ensureApp()).url : await urlFor(await currentSet(values), positionals[0] ? parseTarget(positionals[0]) : null, values);
    openInBrowser(url);
    emit({ url }, () => url);
  },

  async path(args) {
    const { values, positionals } = parse(args);
    const { dir } = await currentSet(values);
    const t = positionals[0] ? parseTarget(positionals[0]) : null;
    const path = t ? join(dir, "pages", t.page, t.round ?? "", t.variation ? `${t.variation}.html` : "") : dir;
    emit({ path }, () => path);
  },

  async put(args) {
    const { values, positionals } = parse(args);
    const [source, dest] = positionals;
    if (!source || !dest) throw usageError("Usage: mockups put <file-or-folder> <destination in the set>");
    const { ref } = await currentSet(values);
    const { path, keptFeedback } = await call("set.put", { ref, source: resolve(source), dest });
    emit({ path, keptFeedback }, () => `Copied to ${path}.${keptFeedback ? " Left out feedback.json: only the app writes the user's feedback." : ""}`);
  },

  async page(args) {
    const [sub, ...rest] = args;
    const { values, positionals } = parse(rest, { title: text, phase: text, summary: text });
    if (sub === "status") return pageStatus(positionals[0], positionals[1], values);
    if (sub !== "add") throw usageError("Usage: mockups page add <page> --title <t> --phase <language|pages>, or mockups page status <page> <status>");
    const page = parsePage(positionals[0]);
    const { ref } = await currentSet(values);
    const result = await call("page.add", { ref, page, title: required(values, "title"), phase: oneOf(str(values, "phase"), ["language", "pages"], "--phase"), ...given({ summary: str(values, "summary") }) });
    emit(result, () => `Added page ${page}.`);
  },

  async round(args) {
    const [sub, ...rest] = args;
    const { values, positionals } = parse(rest, { title: text, kind: text, "brief-file": text, "questions-file": text });
    if (sub !== "add" && sub !== "edit") throw usageError("Usage: mockups round add|edit <page>/<round> [--title <t>] [--kind <k>] [--brief-file <md>] [--questions-file <json>]");
    const target = parseRound(positionals[0]);
    const { ref } = await currentSet(values);
    if (sub === "edit") {
      const result = await call("round.edit", { ref, ...target, ...given({ title: str(values, "title") }), ...(await roundText(values)) });
      return emit(result, () => `Updated ${target.page}/${target.round}.`);
    }
    const result = await call("round.add", { ref, ...target, title: required(values, "title"), kind: oneOf(str(values, "kind"), ["divergent", "converged"], "--kind"), ...(await roundText(values)) });
    emit(result, () => `Added round ${target.page}/${target.round}. Write its mockups in ${result.dir}.`);
  },

  async add(args) {
    const { values, positionals } = parse(args, { file: text, label: text, lead: text, reference: text, test: many, invented: text, state: many });
    const { page, round, variation: id } = parseVariation(positionals[0]);
    const { ref } = await currentSet(values);
    const states = list(values, "state").map((s) => {
      const [name = "", ...query] = s.split("=");
      return { id: name, label: name, ...(query.length && query.join("=") ? { query: query.join("=") } : {}) };
    });
    const variation: Variation = {
      id,
      label: required(values, "label"),
      file: resolve(required(values, "file")),
      lead: required(values, "lead"),
      ...given({ reference: str(values, "reference"), invented: str(values, "invented") }),
      ...(list(values, "test").length ? { tests: list(values, "test") } : {}),
      ...(states.length ? { states } : {}),
    };
    const saved = await call("variation.add", { ref, page, round, variation });
    emit(saved, () => `Registered ${page}/${round}/${id}.`);
  },

  async validate(args) {
    const { values, positionals } = parse(args, { browser: flag, display: text });
    const display = displayFrom(values);
    const { ref } = await currentSet(values);
    const target = positionals[0] ? parseTarget(positionals[0]) : null;
    const { problems } = await call("set.validate", { ref, ...(target ? { page: target.page, ...given({ round: target.round }) } : {}) });
    const views = new Set<string>();
    const browserProblems: { where: string; message: string }[] = [];
    if (values.browser && !errorsOf(problems).length) {
      const { jobsFor, browserCheck } = await import("./shoot.ts");
      const origin = await setOrigin(ref);
      const pages = (await call("set.view", { ref })).pages.filter(pageOk).filter((p) => !target || p.id === target.page);
      for (const page of pages) {
        for (const round of target?.round ? [target.round] : page.rounds.map((r) => r.id)) {
          const resolved = await call("round.resolved", { ref, page: page.id, round, version: null });
          const jobs = jobsFor(origin, ref, resolved, null, given({ variation: target?.variation, display }));
          for (const job of jobs) views.add(viewName(job));
          for (const { job, message } of await browserCheck(jobs)) {
            browserProblems.push({ where: `${page.id}/${round}/${job.variation} · ${job.state} · ${job.device}-${job.orientation} · ${job.display} · ${job.theme}`, message });
          }
        }
      }
    }
    const errors = errorsOf(problems).length + browserProblems.length;
    emit({ ok: errors === 0, problems, browserProblems, ...(values.browser ? { checked: [...views] } : {}) }, () =>
      [
        ...(views.size ? [`Checked on ${[...views].join(", ")}`] : []),
        ...problems.map(formatProblem),
        ...browserProblems.map((b) => `error ${b.where}: ${b.message}`),
        errors ? `${errors} error${errors === 1 ? "" : "s"}` : `OK${problems.length ? ` (${problems.length} warning${problems.length === 1 ? "" : "s"})` : ""}`,
      ].join("\n"),
    );
    return errors ? EXIT.validation : EXIT.ok;
  },

  async present(args) {
    const { values, positionals } = parse(args);
    const target = parseRound(positionals[0]);
    const { ref } = await currentSet(values);
    const { version, warnings, url } = await call("round.present", { ref, ...target });
    for (const w of warnings) log(formatProblem(w));
    emit({ ...target, version, url }, () => `Presented ${target.page}/${target.round} as v${version}.\nReview at ${url}`);
  },

  async wait(args) {
    const { values, positionals } = parse(args, { version: text, "after-revision": text, timeout: text, ...pictureOptions });
    checkPicture(values);
    const target = parseRound(positionals[0]);
    const set = await currentSet(values);
    const { ref } = set;
    const { presentation: at } = await call("round.feedback", { ref, ...target, ...given({ version: int(values, "version") }) });
    const timeout = int(values, "timeout");
    const deadline = timeout === undefined ? Infinity : Date.now() + timeout * 60_000;
    log(`Waiting for feedback on ${target.page}/${target.round} v${at.version}…`);
    for (;;) {
      const ms = Math.max(0, Math.min(25_000, deadline - Date.now()));
      const result = await callPatiently("round.wait", { ref, ...target, version: at.version, after: int(values, "after-revision") ?? 0, ms }, deadline);
      if (result) return tellFeedback(set, target, result, values);
      if (Date.now() >= deadline) throw new MockupsError(EXIT.timeout, `No feedback on ${target.page}/${target.round} v${at.version} within ${timeout} min`);
    }
  },

  async feedback(args) {
    const { values, positionals } = parse(args, { version: text, ...pictureOptions });
    checkPicture(values);
    const target = parseRound(positionals[0]);
    const set = await currentSet(values);
    return tellFeedback(set, target, await call("round.feedback", { ref: set.ref, ...target, ...given({ version: int(values, "version") }) }), values);
  },

  async log(args) {
    const { values, positionals } = parse(args, { version: text });
    const target = parseRound(positionals[0]);
    const decision = positionals.slice(1).join(" ").trim();
    if (!decision) throw usageError("Give the decision text after the round");
    const version = int(values, "version");
    if (!version) throw usageError("--version is required");
    const { ref } = await currentSet(values);
    await call("round.log", { ref, ...target, version, text: decision });
    emit({ ok: true }, () => "Logged.");
  },

  async approve(args) {
    const { values, positionals } = parse(args, { round: text, variation: text, version: text, state: text, by: text });
    const page = parsePage(positionals[0]);
    const version = int(values, "version");
    if (!version) throw usageError("--version is required");
    const { ref } = await currentSet(values);
    const by = oneOf(str(values, "by") ?? "agent", ["user", "agent"], "--by");
    const result = await call("page.approve", { ref, page, round: required(values, "round"), variation: required(values, "variation"), version, by, ...given({ state: str(values, "state") }) });
    emit(result, () => `Approved ${page}: ${result.approved?.round}/${result.approved?.variation} v${result.approved?.version}.`);
  },

  /** Without arguments, the app's status; with a page, that page's. */
  async status(args) {
    const { values, positionals } = parse(args);
    return positionals.length ? pageStatus(positionals[0], positionals[1], values) : appStatus();
  },

  async device(args) {
    const [sub, ...rest] = args;
    const { values, positionals } = parse(rest, { file: text, from: text, set: text, source: many, value: many });
    // Listing works before any set exists.
    const ref = sub === "add" ? (await currentSet(values)).ref : await currentSet(values).then((s) => s.ref, () => null);
    const devices = await call("devices.list", ref ? { ref } : {});
    if (sub === "list") {
      const size = (d: Device, o: Orientation, display: Display) => {
        const area = pageArea(d, o, display);
        return area && `${area.page.width}×${area.page.height}`;
      };
      const rows = Object.values(devices).map((d) => ({
        id: d.id,
        name: d.name,
        kind: d.kind,
        year: d.year ?? null,
        portrait: size(d, "portrait", "app"),
        landscape: size(d, "landscape", "app"),
        browser: { portrait: size(d, "portrait", DEFAULT_DISPLAY), landscape: size(d, "landscape", DEFAULT_DISPLAY) },
        dpr: d.dpr,
      }));
      const both = (screen: string | null, page: string | null) => (screen ? `${screen} → ${page}` : "-").padEnd(22);
      return emit(rows, () =>
        ["Screen → page in a browser tab: portrait, landscape", ...rows.map((r) => `${r.id.padEnd(20)} ${r.kind.padEnd(8)} ${both(r.portrait, r.browser.portrait)} ${both(r.landscape, r.browser.landscape)} @${r.dpr}x  ${r.name}`)].join("\n"),
      );
    }
    if (sub === "show") {
      const d = devices[positionals[0] ?? ""];
      if (!d) throw notFoundError(`Unknown device "${positionals[0] ?? ""}"`);
      return emit(d, () => JSON.stringify(d, null, 2));
    }
    if (sub !== "add" || !ref) throw usageError("Usage: mockups device list | show <id> | add …");
    const file = str(values, "file");
    let definition: unknown;
    if (file) definition = JSON.parse(await readFile(resolve(file), "utf8"));
    else {
      const id = positionals[0];
      const from = devices[required(values, "from")];
      if (!id) throw usageError("Usage: mockups device add <id> --from <existing-id> --value <path>=<value>... --source <url>...");
      if (!from) throw notFoundError(`Unknown device "${str(values, "from")}"`);
      const { notes: _notes, year: _year, ...base } = from;
      definition = applySets({ ...base, id, sources: list(values, "source") }, list(values, "value"));
    }
    const saved = await call("devices.add", { ref, definition });
    emit(saved, () => `Added device ${saved.id}.`);
  },
};

export const viewName = (j: { device: string; orientation: string; display: string; width: number; height: number }) => `${j.device}:${j.orientation} (${j.display}, ${j.width}×${j.height})`;

export async function setOrigin(ref: OpenSet["ref"]): Promise<string> {
  return contentOrigin("localhost", (await ensureApp()).contentPort, ref);
}
