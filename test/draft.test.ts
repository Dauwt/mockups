import assert from "node:assert/strict";
import { test } from "node:test";
import type { Presentation, Question } from "../src/core/schema.ts";
import { draftOf, rebase, said, sameFeedback, stateOf, summary, type Draft } from "../web/lib/draft.ts";

const questions: Question[] = [
  { id: "pick", text: "Which?", kind: "choice", options: ["A", "B"] },
  { id: "why", text: "Why?", kind: "text" },
];
const sent = (revision: number, p: Partial<Presentation>): Presentation => ({ version: 1, presentedAt: "2026-01-01T00:00:00.000Z", state: revision ? "answered" : "awaiting", revision, verdicts: {}, answers: {}, ...p });
const empty: Draft = { verdicts: {}, answers: {}, notes: "" };

test("a draft says only what is filled in and visible", () => {
  const d: Draft = { verdicts: { a: { verdict: undefined, keep: " " }, b: { noteImages: ["x"] } }, answers: { pick: { choice: ["A"], text: "hidden", images: ["y"] }, why: { text: "Because", images: [] } }, notes: " " };
  assert.deepEqual(said(d, questions), { verdicts: { b: { noteImages: ["x"] } }, answers: { pick: { choice: ["A"] }, why: { text: "Because" } } });
  assert.equal(summary(d, questions), "2 answers, 1 image");
  assert.equal(summary(empty, questions), "");
  assert.ok(sameFeedback(d, { ...d, notes: "" }, questions));
  assert.ok(!sameFeedback(d, { ...d, notesImages: ["z"] }, questions));
});

test("feedback sent elsewhere replaces an untouched draft", () => {
  const p = sent(1, { notes: "From the phone", verdicts: { a: { verdict: "like" } } });
  assert.deepEqual(rebase(stateOf(sent(0, {})), p, questions), stateOf(p));
});

test("feedback sent elsewhere and unsent changes both survive", () => {
  const base = draftOf(sent(1, { notes: "Start", notesImages: ["old"], verdicts: { a: { keep: "Bar" } } }));
  const draft: Draft = { verdicts: { a: { keep: "Bar and list", verdict: "mixed" } }, answers: { why: { text: "Mine" } }, notes: "", notesImages: ["old", "mine"] };
  const next = rebase({ draft, base, revision: 1 }, sent(2, { notes: "Start", notesImages: ["old", "theirs"], verdicts: { a: { keep: "Bar" }, b: { verdict: "no" } }, answers: { why: { text: "Theirs" } } }), questions);
  assert.equal(next.revision, 2);
  assert.equal(next.merged, true);
  assert.deepEqual(said(next.draft, questions), {
    verdicts: { a: { verdict: "mixed", keep: "Bar and list" }, b: { verdict: "no" } },
    answers: { why: { text: "Theirs\n\nMine" } },
    notesImages: ["old", "theirs", "mine"],
  });
});

test("what is written while sending stays unsent", () => {
  const base: Draft = { ...empty, notes: "One" };
  const next = rebase({ draft: { ...empty, notes: "One two" }, base, revision: 0 }, sent(1, { notes: "One" }), questions);
  assert.equal(next.draft.notes, "One two");
  assert.ok(!sameFeedback(next.draft, next.base, questions));
});
