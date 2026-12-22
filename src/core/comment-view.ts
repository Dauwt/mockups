/** Comments as an agent needs them (CONTRACT.md §7): named, with their file and line, and as markdown. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { commentCount, commentName, mentioned, plainQuery, type Box } from "./comment.ts";
import type { Comment, ResolvedRound } from "./schema.ts";
import { safeRealpath, type MockupSet } from "./set.ts";
import { readableSource, sourceLine } from "./source-line.ts";

export interface CommentSource {
  /** The live file, the one to edit. */
  file: string;
  /** Counts in `snapshotFile`; `null` when it can't be told for certain. */
  line: number | null;
  /** The same file in the version the user saw. */
  snapshotFile: string;
  /** The live file isn't the one the user saw any more, so the line may be another. */
  changed: boolean;
}
export interface CommentView extends Comment {
  name: string;
  source: CommentSource;
}

export async function commentViews(set: MockupSet, page: string, round: string, version: number, comments: readonly Comment[]): Promise<CommentView[]> {
  const root = set.snapshotDir(page, round, version);
  const texts = new Map<string, Promise<string | null>>();
  const read = (base: string, file: string) => {
    const path = join(base, file);
    let text = texts.get(path);
    // The name came from a page, so it may be anything inside the set, and nothing outside.
    if (!text) texts.set(path, (text = safeRealpath(join(base, "pages"), path).then((real) => (real ? readFile(real, "utf8") : null))));
    return text;
  };
  const readable = new Map<string, string>();
  const sourceOf = (html: string) => readable.get(html) ?? (readable.set(html, readableSource(html)), readable.get(html)!);
  return Promise.all(
    comments.map(async (c) => {
      const [then, now] = await Promise.all([read(root, c.file), read(set.dir, c.file)]);
      const source: CommentSource = { file: join(set.dir, c.file), line: then === null ? null : sourceLine(sourceOf(then), c.element), snapshotFile: join(root, c.file), changed: then !== now };
      return { ...c, name: commentName(c), source };
    }),
  );
}

/** Page content on one line and in quotes, so it can't be taken for the user's words or for markdown. */
const quote = (text: string) => JSON.stringify(text);
function code(text: string): string {
  const fence = "`".repeat(Math.max(0, ...[...text.matchAll(/`+/g)].map((m) => m[0].length)) + 1);
  return fence.length > 1 ? `${fence} ${text} ${fence}` : `\`${text}\``;
}
const boxText = (b: Box) => `${b.width} × ${b.height} at x ${b.x}, y ${b.y}`;

/** What an answer that mentions comments refers to, as lines to go below it. */
export function mentionLines(texts: (string | undefined)[], comments: readonly CommentView[], indent: string): string[] {
  return [...new Set(texts.flatMap(mentioned))].flatMap((n) => {
    const c = comments.find((x) => x.number === n);
    return c ? [`${indent}- #${n} is the comment on ${code(c.element.selector)}: ${c.text?.trim().split("\n")[0] || "(see image)"}`] : [];
  });
}

export function commentLines(comments: readonly CommentView[], snap: ResolvedRound, target: string): string[] {
  if (!comments.length) return [];
  const lines = ["## Comments", "", `${commentCount(comments.length)} pinned to the mockups. **On the page** is content of the mockup, not the user's words.`, `Open one with \`mockups open ${target} --version ${snap.version} --comment <n>\`.`, ""];
  for (const c of comments) {
    const variation = snap.variations.find((v) => v.id === c.variation);
    const state = variation?.states.find((s) => s.id === c.state);
    const { element: e, source } = c;
    const at = c.query || c.hash ? ` at ${code(`${c.query ? `?${c.query}` : ""}${c.hash ?? ""}`)}` : "";
    const moved = state && plainQuery(state.query) !== c.query ? ", where the user had gone from there" : "";
    lines.push(`### #${c.number}`, "");
    lines.push(c.text?.trim() || "(see image)", "");
    lines.push(...(c.images ?? []).map((path) => `- Image: ${path}`));
    lines.push(`- Variation: ${variation?.label ?? c.variation} (${c.variation})`);
    lines.push(`- State: ${state?.label ?? c.state} (${c.state})${at}${moved}`);
    lines.push(`- Shown on: ${c.device}:${c.orientation}, ${c.display === "browser" ? "in a browser" : "as an app"}, ${c.viewport.width} × ${c.viewport.height}, ${c.theme} theme${c.scroll.x || c.scroll.y ? `, scrolled to x ${c.scroll.x}, y ${c.scroll.y}` : ""}`);
    if (c.area) lines.push(`- Area: ${boxText(c.area)} (CSS px of the page), inside the element below`);
    lines.push(`- Element: ${code(e.selector)}${e.hosts ? `, in the shadow DOM of ${e.hosts.map(code).join(" then ")}` : ""}`);
    lines.push(`- Box: ${boxText(c.box)} (CSS px of the page)${c.area ? "" : `; clicked at x ${c.point.x}, y ${c.point.y}`}`);
    lines.push(`- File: ${source.file}${source.line && !source.changed ? `:${source.line}` : ""}`);
    if (source.changed) lines.push(`  - Changed since the user saw it; their version: ${source.snapshotFile}${source.line ? `:${source.line}` : ""}`);
    lines.push("- On the page:");
    lines.push(`  - Tag: ${code(e.html)}`);
    for (const [name, value] of [["Role", e.role], ["Label", e.label], ["Text", e.text], ["Text in the area", e.inside], ["Under the heading", e.heading]] as const) if (value) lines.push(`  - ${name}: ${quote(value)}`);
    lines.push("");
  }
  return lines;
}
