/** Commands for projects and mockup sets. */
import { join, resolve } from "node:path";
import { A11Y_CHECKS, type A11yCheck } from "../core/a11y.ts";
import { usageError } from "../core/errors.ts";
import { parseDeviceSlot } from "../core/ops.ts";
import { attachments } from "../core/views.ts";
import { displayFrom, emit, flag, given, list, many, oneOf, out, isJson, parse, required, str, text, type Values } from "./args.ts";
import { call, currentSet, workspace } from "./client.ts";
import type { Commands } from "./index.ts";

const key = (r: { project: string; set: string }) => `${r.project}/${r.set}`;

/** Checks that `mockups a11y` leaves out for the set; `none` brings all of them back. */
function skipFrom(values: Values): { skip: A11yCheck[] } | undefined {
  const names = list(values, "skip-a11y").flatMap((v) => v.split(","));
  if (!names.length) return undefined;
  return { skip: names.includes("none") ? [] : [...new Set(names.map((n) => oneOf(n, A11Y_CHECKS, "--skip-a11y")))] };
}

/** The set named as an argument, or the current one. */
const namedSet = async (args: ReturnType<typeof parse>) => currentSet({ ...args.values, ...(args.positionals[0] ? { set: args.positionals[0] } : {}) });

export const libraryCommands: Commands = {
  async new(args) {
    const { values, positionals } = parse(args, { name: text, description: text, language: text, device: many, project: text, display: text });
    const name = required(values, "name");
    const devices = list(values, "device").map(parseDeviceSlot);
    const result = await call("library.create", {
      workspace: await workspace(),
      name,
      devices: devices.length ? devices : [{ device: "desktop-1440", orientation: "landscape" }],
      ...given({ set: positionals[0], project: str(values, "project"), description: str(values, "description"), language: str(values, "language"), display: displayFrom(values) }),
    });
    emit(result, () =>
      [
        `Created ${key(result.ref)}. This folder now uses it.`,
        `Files: ${result.dir}`,
        `App: ${result.url}`,
        ...(result.unknownDevices.length ? [`Unknown devices, add them with \`mockups device add\`: ${result.unknownDevices.join(", ")}`] : []),
      ].join("\n"),
    );
  },

  async use(args) {
    const { values, positionals } = parse(args);
    const set = positionals[0] ?? str(values, "set");
    const result = set ? await call("library.use", { workspace: await workspace(), set }) : await currentSet(values);
    emit(result, () => `Using ${key(result.ref)} "${result.name}".\nFiles: ${result.dir}\nApp: ${result.url}`);
  },

  async list(args) {
    const { values } = parse(args, { all: flag, archived: flag });
    const [{ projects, agents }, mine] = await Promise.all([call("overview", {}), call("library.project", { workspace: await workspace() })]);
    const shown = (values.all || !mine ? projects : projects.filter((p) => p.id === mine.id)).map((p) => ({ ...p, sets: p.sets.filter((s) => values.archived || !s.meta.archivedAt) }));
    emit(shown, () => {
      if (!shown.length) return "No mockups yet. Create a set with `mockups new <set> --name <name>`.";
      const lines = shown.flatMap((p) => [
        `${p.name} (${p.id})`,
        ...p.sets.map((s) => {
          const notes = [`${s.approved}/${s.pages} pages approved`, ...(s.awaiting ? [`${s.awaiting} waiting for the user`] : []), ...(agents[key(s.ref)] ? ["agent working"] : []), ...(s.meta.archivedAt ? ["archived"] : []), ...(s.error ? [`broken: ${s.error}`] : [])];
          return `  ${key(s.ref).padEnd(36)} ${s.name} · ${notes.join(" · ")}`;
        }),
      ]);
      if (!values.all && mine && projects.length > 1) lines.push("", "Other projects: `mockups list --all`");
      return lines.join("\n");
    });
  },

  async context(args) {
    const { ref } = await namedSet(parse(args));
    const { markdown, view } = await call("set.context", { ref });
    if (isJson()) return emit(view, () => "");
    out(markdown);
  },

  async inbox(args) {
    const { values } = parse(args, { all: flag });
    const mine = values.all ? null : await call("library.project", { workspace: await workspace() });
    const { answered, awaiting } = await call("inbox", mine ? { project: mine.id } : {});
    emit({ answered, awaiting }, () => {
      const line = (o: (typeof awaiting)[number]) => `  ${key(o.ref)} · ${o.page}/${o.round} v${o.version}: ${o.pageTitle} · ${o.roundTitle}${attachments(o) && ` · ${attachments(o)}`}`;
      return [
        answered.length ? "Answered by the user, not acted on yet:" : "No new feedback.",
        ...answered.map((o) => `${line(o)}\n    mockups feedback ${o.page}/${o.round} --set ${key(o.ref)}`),
        ...(awaiting.length ? ["Waiting for the user:", ...awaiting.map(line)] : []),
      ].join("\n");
    });
  },

  async set(args) {
    const parsed = parse(args, { name: text, description: text, language: text, device: many, display: text, "skip-a11y": many });
    const { ref } = await namedSet(parsed);
    const devices = list(parsed.values, "device").map(parseDeviceSlot);
    const patch = given({ name: str(parsed.values, "name"), description: str(parsed.values, "description"), language: str(parsed.values, "language"), devices: devices.length ? devices : undefined, display: displayFrom(parsed.values), a11y: skipFrom(parsed.values) });
    if (!Object.keys(patch).length) throw usageError("Usage: mockups set [<set>] [--name <n>] [--description <d>] [--language <l>] [--device <id>:<o>]... [--display <browser|app>] [--skip-a11y <check|none>]...");
    const manifest = await call("set.update", { ref, ...patch });
    emit(manifest, () => `Updated ${key(ref)}.`);
  },

  async archive(args) {
    const { ref } = await namedSet(parse(args));
    await call("set.archive", { ref, archived: true });
    emit({ ref, archived: true }, () => `Archived ${key(ref)}. Bring it back with \`mockups unarchive ${key(ref)}\`.`);
  },

  async unarchive(args) {
    const { ref } = await namedSet(parse(args));
    await call("set.archive", { ref, archived: false });
    emit({ ref, archived: false }, () => `${key(ref)} is active again.`);
  },

  async delete(args) {
    const parsed = parse(args);
    if (!parsed.positionals[0]?.includes("/")) throw usageError("Name the set in full: mockups delete <project>/<set>");
    const { ref } = await namedSet(parsed);
    const entry = await call("set.trash", { ref });
    emit(entry, () => `Moved ${key(ref)} to the trash. Undo with \`mockups restore ${entry.id}\`.`);
  },

  async trash(args) {
    parse(args);
    const entries = await call("trash.list", {});
    emit(entries, () => (entries.length ? entries.map((e) => `${e.id}  ${e.projectName} · ${e.name}`).join("\n") : "The trash is empty."));
  },

  async restore(args) {
    const { positionals } = parse(args);
    if (!positionals[0]) throw usageError("Usage: mockups restore <id>   (see `mockups trash`)");
    const result = await call("trash.restore", { id: positionals[0] });
    emit(result, () => `Restored ${key(result.ref)}: ${result.url}`);
  },

  async project(args) {
    const [sub, ...rest] = args;
    const { values, positionals } = parse(rest, { name: text });
    if (sub === "create") {
      if (!positionals[0]) throw usageError("Usage: mockups project create <id> --name <name>");
      const p = await call("project.create", { id: positionals[0], name: required(values, "name") });
      return emit(p, () => `Created project ${p.id}. Add a set with \`mockups new <set> --project ${p.id} --name <name>\`.`);
    }
    if (sub === "rename") {
      if (!positionals[0]) throw usageError("Usage: mockups project rename <id> --name <name>");
      const p = await call("project.update", { id: positionals[0], name: required(values, "name") });
      return emit(p, () => `${p.id} is now called "${p.name}".`);
    }
    if (sub === "link") {
      if (!positionals[0]) throw usageError("Usage: mockups project link <id>   (links this folder's repo)");
      const p = await call("project.update", { id: positionals[0], addRepos: (await workspace()).repos.slice(0, 1) });
      return emit(p, () => `This repo now belongs to ${p.name}.`);
    }
    throw usageError("Usage: mockups project create|rename|link <id>");
  },

  async import(args) {
    const { values, positionals } = parse(args, { name: text, project: text });
    if (!positionals[0]) throw usageError("Usage: mockups import <folder> [--set <id>] [--name <name>] [--project <id>]");
    const result = await call("library.import", {
      workspace: await workspace(),
      source: resolve(positionals[0]),
      ...given({ set: str(values, "set"), project: str(values, "project"), name: str(values, "name") }),
    });
    emit(result, () => `Imported ${key(result.ref)} "${result.name}": ${result.url}\nThe original folder is unchanged.`);
  },

  async export(args) {
    const { values, positionals } = parse(args, { force: flag });
    const { ref } = await currentSet(values);
    const dest = positionals[0] ? resolve(positionals[0]) : join((await workspace()).root, "design", "mockups", ref.set);
    const { dir } = await call("library.export", { ref, dest, force: Boolean(values.force) });
    emit({ dir }, () => `Copied ${key(ref)} to ${dir}.`);
  },
};
