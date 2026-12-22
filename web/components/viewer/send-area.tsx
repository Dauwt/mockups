"use client";
/** Sending and approving, always in reach at the bottom of the sheet, with how things stand. */
import { useRef, useState, type ReactNode } from "react";
import type { SetRef } from "@core/library.ts";
import type { Presentation, ResolvedRound, ResolvedState, ResolvedVariation } from "@core/schema.ts";
import { RpcError, useRpc } from "@/lib/client.tsx";
import { draftOf, said, sameFeedback, summary, type Draft } from "@/lib/draft.ts";
import type { Upload } from "@/lib/use-uploads.ts";
import { Ago } from "../ago.tsx";
import { NavLink } from "../nav-link.tsx";
import { Button } from "../ui/button.tsx";
import { useDialogs } from "../ui/dialog.tsx";
import { Icon } from "../ui/icon.tsx";
import { LiveDot } from "../ui/status.tsx";
import styles from "./send-area.module.css";

export interface NextRound {
  href: string;
  title: string;
}

interface Props {
  refs: SetRef;
  round: ResolvedRound;
  version: number;
  variation: ResolvedVariation;
  state: ResolvedState;
  presentation: Presentation;
  draft: Draft;
  /** Feedback sent elsewhere was combined with this draft. */
  merged: boolean;
  onSent: (draft: Draft, result: Presentation) => void;
  uploads: Upload[];
  /** An agent is waiting for this version's feedback. */
  listening: boolean;
  approved: boolean;
  /** Another round that waits for the user. */
  next: NextRound | null;
  onChanged: () => void;
}

const problem = (e: unknown) => (e instanceof RpcError ? e.message : "The app didn't answer. Check that it is running and try again.");

export function SendArea({ refs, round, version, variation, state, presentation: known, draft, merged, onSent, uploads, listening, approved, next, onChanged }: Props) {
  const rpc = useRpc();
  const { confirm } = useDialogs();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  /** What this page sent, and whether an agent was waiting for it. */
  const [receipt, setReceipt] = useState<{ sent: Presentation; waited: boolean } | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const where = { ref: refs, page: round.page, round: round.id };

  // The answer to sending comes before the page's own data.
  const fresh = receipt && receipt.sent.revision >= known.revision ? receipt : null;
  const presentation = fresh?.sent ?? known;
  const answered = presentation.state === "answered";
  const changed = !sameFeedback(draft, draftOf(presentation), round.questions);
  const pending = uploads.filter((u) => !u.error).length;
  const failed = uploads.length - pending;
  const resting = answered && !changed && !pending && !busy && !error;

  const send = async () => {
    if (sending.current || pending) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const { presentation: sent, waited } = await rpc("round.submit", { ...where, feedback: { version, revision: presentation.revision, ...said(draft, round.questions), ...(draft.lastComment ? { lastComment: draft.lastComment } : {}) } });
      setReceipt({ sent, waited });
      onSent(draft, sent);
      // The button is gone; the keyboard continues from here.
      requestAnimationFrame(() => card.current?.focus({ preventScroll: true }));
    } catch (e) {
      const conflict = e instanceof RpcError && e.status === 409;
      setError(conflict ? "Feedback for this version was also sent from somewhere else. Yours is kept and combined with it: check it and send again." : `Not sent. ${problem(e)}`);
      if (conflict) onChanged();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const approve = async () => {
    const sure = await confirm({ title: `Approve ${variation.label}?`, body: `Version ${version} becomes the design of this page, and an agent can build it.`, action: "Approve" });
    if (!sure) return;
    try {
      await rpc("page.approve", { ...where, variation: variation.id, version, state: state.id, by: "user" });
      setError(null);
      onChanged();
    } catch (e) {
      setError(`Not approved. ${problem(e)}`);
    }
  };

  const what = summary(draftOf(presentation), round.questions) || "No comments";
  const whoHasIt = fresh && (fresh.waited ? "An agent was waiting and has it now." : "No agent was waiting. It finds your answers when it continues.");
  const unsent = summary(draft, round.questions);
  let line: ReactNode;
  if (error) line = null;
  else if (failed) line = `${failed === 1 ? "One image wasn't" : `${failed} images weren't`} added. The reason is below the field.`;
  else if (answered && merged) line = "Feedback sent from somewhere else was added to yours. Check it and send.";
  else if (answered) line = "You have changes that aren't sent yet.";
  else if (listening)
    line = (
      <>
        <LiveDot who="agent" />
        {unsent ? `Not sent yet: ${unsent}. An agent is waiting.` : "An agent is waiting for your answer."}
      </>
    );
  else line = unsent ? `Not sent yet: ${unsent}.` : "No agent is waiting now. It finds your answer when it continues.";

  return (
    <footer className={styles.footer}>
      <p className="sr-only" role="status">
        {fresh && resting && `Sent to the agent: ${what}. ${whoHasIt}`}
      </p>
      {resting ? (
        <div ref={card} tabIndex={-1} className={styles.sent} data-fresh={fresh ? "" : undefined}>
          <span className={styles.mark}>
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="m8.5 14.5 3.8 3.8 7.4-8" pathLength={1} />
            </svg>
          </span>
          <div className={styles.about}>
            <p>
              <b>Sent to the agent</b>
              {presentation.answeredAt && <Ago at={presentation.answeredAt} />}
            </p>
            <p>{what}</p>
            {whoHasIt && <p>{whoHasIt}</p>}
          </div>
        </div>
      ) : (
        <>
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : (
            <p className={styles.status}>{line}</p>
          )}
          <Button variant="primary" size="lg" wide disabled={busy || pending > 0} aria-busy={busy} onClick={send}>
            {busy ? "Sending…" : pending ? `Adding ${pending === 1 ? "an image" : `${pending} images`}…` : answered ? "Send changes" : "Send to the agent"}
          </Button>
        </>
      )}
      {approved ? (
        <p className={styles.approved}>
          <Icon name="check" size={15} />
          <span>{variation.label} is the approved design</span>
        </p>
      ) : (
        <Button size="lg" wide icon="check" className={styles.approve} onClick={approve}>
          <span>Approve {variation.label}</span>
        </Button>
      )}
      {resting && next && (
        <NavLink href={next.href} className={styles.next}>
          <span>Next for you: {next.title}</span>
          <Icon name="arrowRight" size={14} />
        </NavLink>
      )}
    </footer>
  );
}
