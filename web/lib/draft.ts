/** Unsent feedback: what it says, and how it meets feedback that was sent meanwhile. No React, so it can be tested. */
import { commentCount, isEmpty, renumber } from "../../src/core/comment.ts";
import { imageCount, imagesOf } from "../../src/core/image.ts";
import type { Comment, FeedbackSubmission, Presentation, Question } from "../../src/core/schema.ts";

export type Verdict = "like" | "mixed" | "no";
export interface Draft {
  verdicts: FeedbackSubmission["verdicts"];
  answers: FeedbackSubmission["answers"];
  notes: string;
  notesImages?: string[] | undefined;
  /** By number. One without text and images is only being written. */
  comments?: Comment[] | undefined;
  /** The highest number given so far, so a deleted comment's isn't used again. */
  lastComment?: number | undefined;
}
type Said = Omit<FeedbackSubmission, "version" | "revision" | "lastComment">;

/** A draft with the sent feedback it started from, so it is known what the user changed. */
export interface DraftState {
  draft: Draft;
  base: Draft;
  revision: number;
  /** Feedback sent elsewhere was combined with unsent changes. */
  merged?: boolean;
}

export const draftOf = (p: (Said & { lastComment?: number | undefined }) | null): Draft => ({ verdicts: p?.verdicts ?? {}, answers: p?.answers ?? {}, notes: p?.notes ?? "", ...(p?.notesImages ? { notesImages: p.notesImages } : {}), ...(p?.comments ? { comments: p.comments } : {}), ...(p?.lastComment ? { lastComment: p.lastComment } : {}) });
export const stateOf = (p: Presentation | null): DraftState => ({ draft: draftOf(p), base: draftOf(p), revision: p?.revision ?? 0 });

/** What a draft says, without empty fields and without text under an "Other" that isn't chosen any more. */
export function said(d: Draft, questions: readonly Question[]): Said {
  const text = <K extends string>(key: K, value: string | undefined) => (value?.trim() ? { [key]: value } : {});
  const images = <K extends string>(key: K, value: string[] | undefined) => (value?.length ? { [key]: value } : {});
  const filled = <T extends object>(entries: [string, T][]) => Object.fromEntries(entries.filter(([, entry]) => Object.keys(entry).length)) as Record<string, T>;
  const open = (id: string, choice: string[] | undefined) => questions.find((q) => q.id === id)?.kind === "text" || choice?.includes("Other");
  const comments = (d.comments ?? []).filter((c) => !isEmpty(c)).map(({ text: words, images: pictures, ...c }) => ({ ...c, ...text("text", words), ...images("images", pictures) }));
  return {
    verdicts: filled(Object.entries(d.verdicts).map(([id, v]) => [id, { ...(v.verdict ? { verdict: v.verdict } : {}), ...text("keep", v.keep), ...images("keepImages", v.keepImages), ...text("note", v.note), ...images("noteImages", v.noteImages) }])),
    answers: filled(Object.entries(d.answers).map(([id, a]) => [id, { ...(a.choice?.length ? { choice: a.choice } : {}), ...(open(id, a.choice) ? { ...text("text", a.text), ...images("images", a.images) } : {}) }])),
    ...text("notes", d.notes),
    ...images("notesImages", d.notesImages),
    ...(comments.length ? { comments } : {}),
  };
}

/** Whether two drafts say the same, whatever the order they were filled in. */
export function sameFeedback(a: Draft, b: Draft, questions: readonly Question[]): boolean {
  const digest = (d: Draft) =>
    JSON.stringify(said(d, questions), (key, value: unknown) => {
      if (key === "choice") return (value as string[]).toSorted();
      if (typeof value === "string") return value.trim();
      return value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1))) : value;
    });
  return digest(a) === digest(b);
}

/** The highest number a comment of this draft has or had. */
export const highestNumber = (d: Draft) => Math.max(d.lastComment ?? 0, ...(d.comments ?? []).map((c) => c.number));

/** "3 verdicts, 4 answers, 3 comments, 2 images" */
export function summary(d: Draft, questions: readonly Question[]): string {
  const { verdicts, answers, notes, notesImages, comments = [] } = said(d, questions);
  const all = Object.values(verdicts);
  const n = (count: number, what: string) => (count ? [`${count} ${what}${count === 1 ? "" : "s"}`] : []);
  const images = imagesOf({ verdicts, answers, notesImages, comments }).length;
  return [
    ...n(all.filter((v) => v.verdict).length, "verdict"),
    ...n(Object.keys(answers).length, "answer"),
    ...(comments.length ? [commentCount(comments.length)] : []),
    ...n([...all.flatMap((v) => [v.keep, v.note]), notes].filter(Boolean).length, "note"),
    ...(images ? [imageCount(images)] : []),
  ].join(", ");
}

/**
 * Moves a draft onto feedback sent after it began, from this tab, another one or another device. What the user didn't
 * touch follows the new feedback. Text written in both places is joined and images add up, so nothing is lost.
 */
export function rebase({ draft, base, ...rest }: DraftState, p: Presentation, questions: readonly Question[]): DraftState {
  const theirs = draftOf(p);
  return combine({ draft: withFreeNumbers(draft, theirs), base, ...rest }, theirs, p, questions);
}

/** A number that was sent is taken. Comments that got the same one here move on, and what was written about them too. */
function withFreeNumbers(mine: Draft, theirs: Draft): Draft {
  const taken = new Map((theirs.comments ?? []).map((c) => [c.number, c.id]));
  let next = Math.max(highestNumber(mine), highestNumber(theirs));
  const numbers = new Map<number, number>();
  for (const c of mine.comments ?? []) if (taken.has(c.number) && taken.get(c.number) !== c.id && !theirs.comments!.some((t) => t.id === c.id)) numbers.set(c.number, ++next);
  if (!numbers.size) return mine;
  const text = (t: string | undefined) => (t === undefined ? t : renumber(t, numbers));
  return {
    ...mine,
    verdicts: Object.fromEntries(Object.entries(mine.verdicts).map(([id, v]) => [id, { ...v, keep: text(v.keep), note: text(v.note) }])),
    answers: Object.fromEntries(Object.entries(mine.answers).map(([id, a]) => [id, { ...a, text: text(a.text) }])),
    notes: renumber(mine.notes, numbers),
    comments: mine.comments!.map((c) => ({ ...c, number: numbers.get(c.number) ?? c.number, text: text(c.text) })),
  };
}

function combine({ draft: mine, base }: DraftState, theirs: Draft, p: Presentation, questions: readonly Question[]): DraftState {
  const pick = <T>(b: T, m: T, t: T): T => (JSON.stringify(m) === JSON.stringify(b) ? t : m);
  const text = (b = "", m = "", t = "") => {
    if (m === b) return t;
    if (t === b || m.includes(t)) return m;
    return t.includes(m) ? t : `${t}\n\n${m}`;
  };
  const images = (b: string[] = [], m: string[] = [], t: string[] = []) => [...t.filter((x) => m.includes(x) || !b.includes(x)), ...m.filter((x) => !t.includes(x) && !b.includes(x))];
  const each = <T extends object>(b: Record<string, T>, m: Record<string, T>, t: Record<string, T>, merge: (b: Partial<T>, m: Partial<T>, t: Partial<T>) => T) =>
    Object.fromEntries([...new Set([...Object.keys(t), ...Object.keys(m)])].map((id) => [id, merge(b[id] ?? {}, m[id] ?? {}, t[id] ?? {})]));
  const byId = (d: Draft) => new Map((d.comments ?? []).map((c) => [c.id, c]));
  const [was, ours, sent] = [byId(base), byId(mine), byId(theirs)];
  const comments = [...new Set([...sent.keys(), ...ours.keys()])]
    .flatMap((id): Comment[] => {
      const [b, m, t] = [was.get(id), ours.get(id), sent.get(id)];
      // Deleted on one side: that counts, unless the other side changed it meanwhile.
      if (!m || !t) return b && JSON.stringify(b) === JSON.stringify(m ?? t) ? [] : [(m ?? t)!];
      return [{ ...pick(b ?? m, m, t), number: t.number, text: text(b?.text, m.text, t.text), images: images(b?.images, m.images, t.images) }];
    })
    .sort((a, b) => a.number - b.number);
  const last = Math.max(highestNumber(mine), highestNumber(theirs));
  const draft: Draft = {
    verdicts: each(base.verdicts, mine.verdicts, theirs.verdicts, (b, m, t) => ({
      verdict: pick(b.verdict, m.verdict, t.verdict),
      keep: text(b.keep, m.keep, t.keep),
      keepImages: images(b.keepImages, m.keepImages, t.keepImages),
      note: text(b.note, m.note, t.note),
      noteImages: images(b.noteImages, m.noteImages, t.noteImages),
    })),
    answers: each(base.answers, mine.answers, theirs.answers, (b, m, t) => ({ choice: pick(b.choice, m.choice, t.choice), text: text(b.text, m.text, t.text), images: images(b.images, m.images, t.images) })),
    notes: text(base.notes, mine.notes, theirs.notes),
    notesImages: images(base.notesImages, mine.notesImages, theirs.notesImages),
    ...(comments.length ? { comments } : {}),
    ...(last ? { lastComment: last } : {}),
  };
  // Without changes of its own, a draft is simply what was sent.
  if (sameFeedback(draft, theirs, questions)) return stateOf(p);
  return { draft, base: theirs, revision: p.revision, merged: true };
}
