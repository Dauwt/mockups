import { Fragment } from "react";
import { Page } from "@/components/library/page.tsx";
import { NumberMark } from "@/components/comments/pin.tsx";
import { NavLink } from "@/components/nav-link.tsx";
import { cx } from "@/components/ui/cx.ts";
import { ImageStrip } from "@/components/ui/image-strip.tsx";
import { EmptyState, PageHeader, SectionTitle } from "@/components/ui/page-header.tsx";
import { StatusMark } from "@/components/ui/status.tsx";
import { hub, orNotFound } from "@/lib/hub.ts";
import type { SetRef } from "@core/library.ts";
import { paths } from "@core/urls.ts";
import type { DecisionEntry } from "@server/hub.ts";
import styles from "./decisions.module.css";

export const metadata = { title: "Decision log" };

const VERDICT = { like: "Like", mixed: "Mixed", no: "No" } as const;
const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default async function DecisionsPage({ params }: { params: Promise<{ project: string; set: string }> }) {
  const ref = await params;
  const pages = await orNotFound(hub().decisionLog(ref));
  return (
    <main className="main">
      <Page>
        <PageHeader title="Decision log">{pages.length > 0 && "What you said about each version, and what the agents decided from it. Newest first."}</PageHeader>
        {!pages.length && (
          <EmptyState icon="history" title="No decisions yet">
            What you answer and what the agents decide from it is collected here.
          </EmptyState>
        )}
        {pages.map((p) => (
          <section key={p.page} className={styles.page}>
            <SectionTitle>{p.title}</SectionTitle>
            <ol className={styles.timeline}>
              {p.entries.map((e) => (
                <Entry key={`${e.round}-${e.version}`} refs={ref} page={p.page} entry={e} />
              ))}
            </ol>
          </section>
        ))}
      </Page>
    </main>
  );
}

function Entry({ refs, page, entry: e }: { refs: SetRef; page: string; entry: DecisionEntry }) {
  const said = e.verdicts.length + e.answers.length > 0 || e.notes || e.notesImages.length > 0 || e.comments.length > 0;
  return (
    <li data-glide>
      <span className={styles.mark}>{e.approved ? <StatusMark status="approved" /> : <i className={cx(!e.answeredAt && styles.open)} />}</span>
      <div className={styles.head}>
        <NavLink href={`${paths.target(refs, page, e.round)}?version=${e.version}`}>
          {e.roundTitle} v{e.version}
        </NavLink>
        {e.answeredAt ? <time dateTime={e.answeredAt}>{day(e.answeredAt)}</time> : !e.approved && <span className={styles.when}>Not answered</span>}
      </div>
      {e.approved && <p className={styles.approved}>Approved {e.approved}</p>}
      {e.decisions.length > 0 && (
        <div className={styles.decided}>
          <span className={styles.label}>Decided</span>
          {e.decisions.map((d) => (
            <p key={d}>{d}</p>
          ))}
        </div>
      )}
      {said && (
        <dl className={styles.said}>
          {e.verdicts.map((v) => (
            <Fragment key={v.label}>
              <dt>{v.label}</dt>
              <dd>
                {v.verdict && <p className={cx(styles.verdict, styles[v.verdict])}>{VERDICT[v.verdict]}</p>}
                {(v.keep || (v.keepImages?.length ?? 0) > 0) && (
                  <p>
                    <span className="muted">Keep:</span> {v.keep}
                  </p>
                )}
                <ImageStrip refs={refs} images={v.keepImages ?? []} className={styles.images} />
                {v.note && <p>{v.note}</p>}
                <ImageStrip refs={refs} images={v.noteImages ?? []} className={styles.images} />
              </dd>
            </Fragment>
          ))}
          {e.answers.map((a) => (
            <Fragment key={a.question}>
              <dt>{a.question}</dt>
              <dd>
                {a.answer}
                <ImageStrip refs={refs} images={a.images} className={styles.images} />
              </dd>
            </Fragment>
          ))}
          {e.comments.length > 0 && (
            <>
              <dt>Comments</dt>
              <dd>
                {e.comments.map((c) => (
                  <div key={c.number} className={styles.comment}>
                    <NumberMark number={c.number} />
                    <div>
                      {c.text && <p>{c.text}</p>}
                      <ImageStrip refs={refs} images={c.images ?? []} className={styles.images} />
                      <NavLink href={`${paths.target(refs, page, e.round)}?version=${e.version}&${c.query}`}>
                        {c.name}, {c.where}
                      </NavLink>
                    </div>
                  </div>
                ))}
              </dd>
            </>
          )}
          {(e.notes || e.notesImages.length > 0) && (
            <>
              <dt>Notes</dt>
              <dd className={styles.notes}>
                {e.notes}
                <ImageStrip refs={refs} images={e.notesImages} className={styles.images} />
              </dd>
            </>
          )}
        </dl>
      )}
    </li>
  );
}
