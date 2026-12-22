"use client";
import type { SetRef } from "@core/library.ts";
import type { Question as Asked } from "@core/schema.ts";
import type { Draft } from "@/lib/use-draft.ts";
import type { Uploads } from "@/lib/use-uploads.ts";
import { Clamp } from "../ui/clamp.tsx";
import { Icon } from "../ui/icon.tsx";
import { Field } from "./field.tsx";
import styles from "./question.module.css";

/** The app adds this one itself. */
const IS_OTHER = /^other\s*(?:…|\.{3})?$/i;

type Answer = Draft["answers"][string];

interface Props {
  refs: SetRef;
  uploads: Uploads;
  question: Asked;
  number: number;
  answer: Answer;
  /** Gets the answer as it is then, because an upload can finish late. */
  onAnswer: (change: (a: Answer) => Partial<Answer>) => void;
}

export function Question({ refs, uploads, question: q, number, answer, onAnswer }: Props) {
  const chosen = answer.choice ?? [];
  const multi = q.kind === "multi";
  const pick = (option: string) => {
    const on = chosen.includes(option);
    onAnswer(() => ({ choice: multi ? (on ? chosen.filter((x) => x !== option) : [...chosen, option]) : on ? [] : [option] }));
  };
  return (
    <div className={styles.question} role="group" aria-labelledby={`q-${q.id}`}>
      <div className={styles.text}>
        <span className={styles.number}>{number}</span>
        <Clamp what={`question ${number}`}>
          {/* Agents often number their questions too. */}
          <span id={`q-${q.id}`}>{q.text.replace(/^\d+[.)]\s+/, "")}</span>
        </Clamp>
      </div>
      {q.kind !== "text" && (
        <div className={styles.options} data-kind={q.kind}>
          {[...(q.options ?? []).filter((o) => !IS_OTHER.test(o)), "Other"].map((o) => (
            <button key={o} type="button" aria-pressed={chosen.includes(o)} onClick={() => pick(o)}>
              <i>{multi && chosen.includes(o) && <Icon name="check" size={11} strokeWidth={3} />}</i>
              {o === "Other" ? "Other…" : o}
            </button>
          ))}
        </div>
      )}
      {(q.kind === "text" || chosen.includes("Other")) && (
        <Field
          id={`answer:${q.id}`}
          refs={refs}
          uploads={uploads}
          label={q.kind === "text" ? "Your answer" : "Describe it"}
          value={answer.text ?? ""}
          images={answer.images}
          onChange={(text) => onAnswer(() => ({ text }))}
          onImages={(fn) => onAnswer((a) => ({ images: fn(a.images ?? []) }))}
        />
      )}
    </div>
  );
}
