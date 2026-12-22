/** What changed between two versions of a round in its manifest and files (CONTRACT.md §9), without rendering anything. */
import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { exists, sha256 } from "./fsutil.ts";
import type { ResolvedRound, ResolvedState, ResolvedVariation } from "./schema.ts";
import { walk, type MockupSet } from "./set.ts";

export interface FileChanges {
  added: string[];
  removed: string[];
  changed: string[];
}

/** Files of a round and the shared ones it can use, by path in the set. */
async function filesOf(set: MockupSet, page: string, round: string, version: number | null): Promise<Map<string, string>> {
  const root = version === null ? set.dir : set.snapshotDir(page, round, version);
  const files = new Map<string, string>();
  for (const dir of [join(root, "pages", page, round), join(root, "shared")]) {
    if (!(await exists(dir))) continue;
    await Promise.all(
      (await walk(dir)).map(async (path) => {
        const name = relative(root, path).replaceAll("\\", "/");
        if (/\/(feedback|round)\.json$/.test(name) && name.startsWith("pages/")) return;
        files.set(name, sha256(await readFile(path)));
      }),
    );
  }
  return files;
}

export async function fileChanges(set: MockupSet, page: string, round: string, from: number | null, to: number | null): Promise<FileChanges> {
  const [a, b] = await Promise.all([filesOf(set, page, round, from), filesOf(set, page, round, to)]);
  const names = [...new Set([...a.keys(), ...b.keys()])].sort();
  return {
    added: names.filter((f) => !a.has(f)),
    removed: names.filter((f) => !b.has(f)),
    changed: names.filter((f) => a.has(f) && b.has(f) && a.get(f) !== b.get(f)),
  };
}

/** Whether a variation could look different: its own file changed, or one that several variations can use. */
export function touches(changes: FileChanges, round: ResolvedRound, variation: string): boolean {
  const pageOf = (v: ResolvedVariation) => `pages/${round.page}/${round.id}/${v.file.replace(/^\.\//, "")}`;
  const others = new Set(round.variations.filter((v) => v.id !== variation).map(pageOf));
  const own = round.variations.find((v) => v.id === variation);
  return [...changes.added, ...changes.removed, ...changes.changed].some((f) => (own && f === pageOf(own)) || !others.has(f));
}

const list = (ids: string[]) => ids.join(", ");
function named<T extends { id: string }>(what: string, a: T[], b: T[], out: string[]): { a: T; b: T }[] {
  const [added, removed] = [b.filter((x) => !a.some((y) => y.id === x.id)), a.filter((x) => !b.some((y) => y.id === x.id))];
  if (added.length) out.push(`${what} added: ${list(added.map((x) => x.id))}`);
  if (removed.length) out.push(`${what} removed: ${list(removed.map((x) => x.id))}`);
  return a.flatMap((x) => b.filter((y) => y.id === x.id).map((y) => ({ a: x, b: y })));
}
const slots = (s: { devices: ResolvedState["devices"] }) => s.devices.map((d) => `${d.device}:${d.orientation}`);
const quote = (s: string | undefined) => (s === undefined ? "nothing" : `"${s.length > 80 ? `${s.slice(0, 79)}…` : s}"`);

/** Lines about variations, states, questions, devices and texts. */
export function manifestChanges(a: ResolvedRound, b: ResolvedRound, only?: string): string[] {
  const out: string[] = [];
  const pick = (r: ResolvedRound) => (only ? r.variations.filter((v) => v.id === only) : r.variations);
  for (const { a: v, b: w } of named("Variations", pick(a), pick(b), out)) {
    const at = pick(a).length > 1 ? `${v.id}: ` : "";
    for (const key of ["label", "lead", "reference", "invented", "file"] as const) if (v[key] !== w[key]) out.push(`${at}${key} ${quote(v[key])} → ${quote(w[key])}`);
    for (const { a: s, b: t } of named(`${at}States`, v.states, w.states, out)) {
      if (s.query !== t.query) out.push(`${at}state ${s.id}: address ${quote(s.query)} → ${quote(t.query)}`);
      if (s.label !== t.label) out.push(`${at}state ${s.id}: label ${quote(s.label)} → ${quote(t.label)}`);
      if (slots(s).join() !== slots(t).join() && (slots(s).join() !== slots(a).join() || slots(t).join() !== slots(b).join())) out.push(`${at}state ${s.id}: devices ${list(slots(s))} → ${list(slots(t))}`);
      if (s.themes.join() !== t.themes.join()) out.push(`${at}state ${s.id}: themes ${list(s.themes)} → ${list(t.themes)}`);
    }
  }
  for (const { a: q, b: r } of named("Questions", a.questions, b.questions, out)) {
    if (q.text !== r.text) out.push(`question ${q.id}: ${quote(q.text)} → ${quote(r.text)}`);
    if ((q.options ?? []).join("|") !== (r.options ?? []).join("|")) out.push(`question ${q.id}: options ${quote((q.options ?? []).join(", "))} → ${quote((r.options ?? []).join(", "))}`);
  }
  const [from, to] = [slots(a), slots(b)];
  const [added, removed] = [to.filter((d) => !from.includes(d)), from.filter((d) => !to.includes(d))];
  if (added.length) out.push(`Devices added: ${list(added)}`);
  if (removed.length) out.push(`Devices removed: ${list(removed)}`);
  if (a.title !== b.title) out.push(`title ${quote(a.title)} → ${quote(b.title)}`);
  if (a.brief !== b.brief) out.push("The brief changed");
  return out;
}
