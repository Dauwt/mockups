/** Finds the line an element was written on. It answers only when exactly one start tag can be the one (CONTRACT.md §7). */
import type { CommentElement } from "./schema.ts";

const TAGS = /<([a-z][\w:.-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/gi;
const ATTRIBUTES = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) => s.replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|([a-z]+));/gi, (all, dec?: string, hex?: string, name?: string) => (name ? (ENTITIES[name.toLowerCase()] ?? all) : String.fromCodePoint(Math.min(0x10ffff, dec ? Number(dec) : parseInt(hex!, 16)))));

function attributes(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [, name, a, b, c] of text.matchAll(ATTRIBUTES)) out.set(name!.toLowerCase(), decode(a ?? b ?? c ?? ""));
  return out;
}
const same = (a: Map<string, string>, b: Map<string, string>) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
/** Compared without spaces and case, which the page's styles change. */
const key = (s: string) => s.replace(/\s+/g, "").toLowerCase();
const blank = (s: string) => s.replace(/[^\n]/g, " ");
/** Blanks everything from `open` to `close`, keeping the lines. Searched by hand: a pattern is slow on tags that never close. */
function blankOut(html: string, lower: string, open: string, close: string): string {
  const out: string[] = [];
  let at = 0;
  for (;;) {
    const from = lower.indexOf(open, at);
    const to = from < 0 ? -1 : lower.indexOf(close, from + open.length);
    if (to < 0) return out.join("") + html.slice(at);
    const end = to + close.length;
    out.push(html.slice(at, from), blank(html.slice(from, end)));
    at = end;
  }
}
/** A page without its comments and styles, whose tags aren't elements. */
export function readableSource(html: string): string {
  const source = blankOut(html, html.toLowerCase(), "<!--", "-->");
  return blankOut(source, source.toLowerCase(), "<style", "</style>");
}

/** `source` is from `readableSource`, once for all the comments of a file. */
export function sourceLine(source: string, element: Pick<CommentElement, "tag" | "html" | "text">): number | null {
  const [own] = [...element.html.matchAll(TAGS)];
  // Without its whole start tag, it can't be told apart from another element.
  if (!own || own[1]!.toLowerCase() !== element.tag.toLowerCase() || own[0] !== element.html) return null;
  const wanted = attributes(own[2]!);
  const id = wanted.get("id");
  const words = key(element.text?.replace(/…$/, "") ?? "").slice(0, 60);
  const found: number[] = [];
  for (const m of source.matchAll(TAGS)) {
    const attrs = attributes(m[2]!);
    if (id) {
      // Any tag with this id counts: two of them, and it can't be told.
      if (attrs.get("id") !== id) continue;
      if (m[1]!.toLowerCase() !== element.tag.toLowerCase()) return null;
    } else {
      if (m[1]!.toLowerCase() !== element.tag.toLowerCase() || !same(attrs, wanted)) continue;
      const from = m.index + m[0].length;
      const after = key(decode(source.slice(from, from + 2000).replace(/<[^>]*>/g, "")));
      if (words.length < 2 || !after.startsWith(words)) continue;
    }
    found.push(m.index);
    if (found.length > 1) return null;
  }
  return found.length ? source.slice(0, found[0]).split("\n").length : null;
}
