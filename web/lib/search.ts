/** Matching for the command palette: words in any order, accents and case ignored. */
import type { SearchItem } from "@server/hub.ts";

export type Kind = SearchItem["kind"] | "command";

/** What can be searched. `name` counts more than `rest`. */
export interface Searchable {
  kind: Kind;
  name: string;
  rest: string;
}

export const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export const wordsOf = (query: string) => plain(query).split(/\s+/).filter(Boolean);

const WEIGHT: Record<Kind, number> = { set: 6, page: 5, command: 4, project: 3, round: 2, variation: 1, state: 0 };

function score({ kind, name }: Searchable, words: string[]) {
  const whole = words.join(" ");
  const inName = words.every((w) => name.includes(w));
  const starts = words.every((w) => name.startsWith(w) || name.includes(` ${w}`));
  return WEIGHT[kind] + (name === whole ? 40 : 0) + (name.startsWith(whole) ? 20 : 0) + (starts ? 12 : 0) + (inName ? 10 : 0);
}

export interface Found<T> {
  kind: Kind;
  items: T[];
  /** Matches, including those left out. */
  total: number;
}

/** Matches by kind, the kind with the best one first. */
export function search<T extends Searchable>(all: readonly T[], words: string[], perKind: number): Found<T>[] {
  const groups = new Map<Kind, { best: number; scored: [number, T][] }>();
  for (const item of all) {
    if (!words.every((w) => item.name.includes(w) || item.rest.includes(w))) continue;
    const s = score(item, words);
    const group = groups.get(item.kind);
    if (!group) groups.set(item.kind, { best: s, scored: [[s, item]] });
    else {
      group.best = Math.max(group.best, s);
      group.scored.push([s, item]);
    }
  }
  return [...groups]
    .sort(([, a], [, b]) => b.best - a.best)
    .map(([kind, { scored }]) => ({ kind, total: scored.length, items: scored.sort((a, b) => b[0] - a[0]).slice(0, perKind).map(([, item]) => item) }));
}

/** The text in pieces, with the ones that match a word marked. */
export function emphasize(text: string, words: string[]): { text: string; match: boolean }[] {
  // `plain` can change the length, so every plain character remembers where it came from.
  const chars = [...text];
  let flat = "";
  const from: number[] = [];
  chars.forEach((c, i) => {
    const p = plain(c);
    flat += p;
    for (let n = 0; n < p.length; n++) from.push(i);
  });
  const hit = new Set<number>();
  for (const w of words) for (let at = flat.indexOf(w); at >= 0; at = flat.indexOf(w, at + w.length)) for (let n = at; n < at + w.length; n++) hit.add(from[n]!);
  const out: { text: string; match: boolean }[] = [];
  chars.forEach((c, i) => {
    const last = out.at(-1);
    if (last && last.match === hit.has(i)) last.text += c;
    else out.push({ text: c, match: hit.has(i) });
  });
  return out;
}
