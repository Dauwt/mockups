"use client";
/** The brief, the questions and the user's feedback for one version. */
import { useRef, type ReactNode } from "react";
import type { SetRef } from "@core/library.ts";
import type { Presentation, ResolvedRound, ResolvedState, ResolvedVariation } from "@core/schema.ts";
import { useSetting } from "@/lib/settings.tsx";
import type { ChangeDraft, Draft } from "@/lib/use-draft.ts";
import type { Uploads } from "@/lib/use-uploads.ts";
import styles from "./review-sheet.module.css";
import { CommentList } from "./comments/comment-list.tsx";
import { useComments } from "./comments/comments.tsx";
import { Icon } from "./ui/icon.tsx";
import type { Panel } from "./ui/slide.ts";
import { Slide } from "./ui/slide-panel.tsx";
import { Brief } from "./viewer/brief.tsx";
import { Field } from "./viewer/field.tsx";
import { Question } from "./viewer/question.tsx";
import { SendArea, type NextRound } from "./viewer/send-area.tsx";
import { VerdictPicker } from "./viewer/verdict.tsx";

interface Props {
  refs: SetRef;
  round: ResolvedRound;
  version: number | null;
  variation: ResolvedVariation;
  state: ResolvedState;
  briefHtml: string;
  presentation: Presentation | null;
  draft: Draft;
  merged: boolean;
  changeDraft: ChangeDraft;
  onSent: (draft: Draft, result: Presentation) => void;
  listening: boolean;
  uploads: Uploads;
  approved: boolean;
  next: NextRound | null;
  onChanged: () => void;
}

/** A file dropped beside a field would replace the app with that file. */
const ignoreFiles = (e: React.DragEvent) => {
  if (!e.dataTransfer.types.includes("Files")) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "none";
};

export function ReviewSheet(props: Props) {
  const { refs, round, version, variation, presentation, draft, changeDraft, uploads } = props;
  const comments = useComments();
  const { id } = variation;
  const current = draft.verdicts[id] ?? {};
  type Entry = Draft["verdicts"][string];
  const change = (patch: (v: Entry) => Entry) => changeDraft((d) => ({ ...d, verdicts: { ...d.verdicts, [id]: { ...d.verdicts[id], ...patch(d.verdicts[id] ?? {}) } } }));
  const judged = round.variations.filter((v) => draft.verdicts[v.id]?.verdict).length;
  return (
    <Sheet>
      <div className={styles.inner}>
        <header className={styles.header}>
          <h2>{presentation ? "Your review" : "About this round"}</h2>
          {version !== null && <span>v{version}</span>}
        </header>
        <div className={styles.body}>
          {!presentation && (
            <p className={styles.draft}>
              <Icon name="pencil" size={14} />
              These are the files the agent is working on. You can give feedback once it presents them.
            </p>
          )}
          {props.briefHtml ? (
            <Section title="From the agent">
              <Brief html={props.briefHtml} />
            </Section>
          ) : (
            !presentation && <p className={styles.quiet}>The agent hasn&apos;t written a brief for this round.</p>
          )}
          {presentation && (
            <>
              <Section title={variation.label} aside={round.variations.length > 1 && `${judged} of ${round.variations.length} judged`}>
                <VerdictPicker value={current.verdict} onChange={(verdict) => change(() => ({ verdict }))} />
                <div className={styles.fields}>
                  <Field
                    key={`keep:${id}`}
                    id={`keep:${id}`}
                    refs={refs}
                    uploads={uploads}
                    rows={1}
                    label="What would you keep from this one?"
                    value={current.keep ?? ""}
                    images={current.keepImages}
                    onChange={(keep) => change(() => ({ keep }))}
                    onImages={(fn) => change((v) => ({ keepImages: fn(v.keepImages ?? []) }))}
                  />
                  <Field
                    key={`note:${id}`}
                    id={`note:${id}`}
                    refs={refs}
                    uploads={uploads}
                    rows={1}
                    label="Notes on this one"
                    value={current.note ?? ""}
                    images={current.noteImages}
                    onChange={(note) => change(() => ({ note }))}
                    onImages={(fn) => change((v) => ({ noteImages: fn(v.noteImages ?? []) }))}
                  />
                </div>
              </Section>
              {comments && (
                <Section title="Comments" aside={comments.list.length > 0 && comments.list.length}>
                  <CommentList comments={comments} round={round} />
                </Section>
              )}
              {round.questions.length > 0 && (
                <Section title="Questions">
                  <div className={styles.questions}>
                    {round.questions.map((q, i) => (
                      <Question
                        key={q.id}
                        refs={refs}
                        uploads={uploads}
                        question={q}
                        number={i + 1}
                        answer={draft.answers[q.id] ?? {}}
                        onAnswer={(fn) => changeDraft((d) => ({ ...d, answers: { ...d.answers, [q.id]: { ...d.answers[q.id], ...fn(d.answers[q.id] ?? {}) } } }))}
                      />
                    ))}
                  </div>
                </Section>
              )}
              <Section title="Anything else">
                <Field
                  id="notes"
                  refs={refs}
                  uploads={uploads}
                  rows={3}
                  label="What you liked, what you didn't, ideas…"
                  value={draft.notes}
                  images={draft.notesImages}
                  onChange={(notes) => changeDraft((d) => ({ ...d, notes }))}
                  onImages={(fn) => changeDraft((d) => ({ ...d, notesImages: fn(d.notesImages ?? []) }))}
                />
              </Section>
            </>
          )}
        </div>
        {presentation && version !== null && <SendArea {...props} version={version} presentation={presentation} uploads={uploads.list} />}
      </div>
    </Sheet>
  );
}

function sheetPanel(sheet: HTMLElement): Panel {
  const inner = sheet.firstElementChild as HTMLElement;
  const open = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sheet"));
  return {
    closed: 0,
    open,
    isOpen: () => sheet.dataset.open === "true",
    // Closed it is hidden, wherever it is.
    width: () => (getComputedStyle(sheet).visibility === "hidden" ? 0 : sheet.getBoundingClientRect().right - inner.getBoundingClientRect().left),
    hold: (on) => void sheet.toggleAttribute("data-sliding", on),
    move: (from, to, timing) => [inner.animate({ translate: [`${-from}px`, `${-to}px`] }, timing)],
  };
}

/** Apart, so that opening and closing it doesn't render what is inside. */
function Sheet({ children }: { children: ReactNode }) {
  const open = useSetting("sheetOpen");
  const sheet = useRef<HTMLElement>(null);
  return (
    <Slide open={open} easing="--ease-out" panel={() => sheetPanel(sheet.current!)}>
      <aside ref={sheet} className={styles.sheet} data-open={open} inert={!open} aria-label="Review" onDragOver={ignoreFiles} onDrop={ignoreFiles}>
        {children}
      </aside>
    </Slide>
  );
}

const Section = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <section className={styles.section}>
    <h3>
      <span title={title}>{title}</span>
      {aside && <small>{aside}</small>}
    </h3>
    {children}
  </section>
);
