/** How far a page is, what waits, and what is live. One place decides how each looks. */
import type { PageOk } from "@core/views.ts";
import { cx } from "./cx.ts";
import styles from "./status.module.css";

export type PageStatus = PageOk["status"];

/** A circle that fills up as the page advances: exploring, converging, approved, implemented. */
export function StatusMark({ status, size = 14 }: { status: PageStatus; size?: number }) {
  const c = "currentColor";
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" className={cx(styles.mark, styles[status])} role="img" aria-label={status}>
      {status === "exploring" && <circle cx="7" cy="7" r="5.2" fill="none" stroke={c} strokeWidth="1.5" strokeDasharray="2.2 1.88" />}
      {status === "converging" && (
        <>
          <circle cx="7" cy="7" r="5.2" fill="none" stroke={c} strokeWidth="1.5" />
          <path d="M7 4a3 3 0 0 1 0 6z" fill={c} />
        </>
      )}
      {(status === "approved" || status === "implemented") && (
        <>
          <circle cx="7" cy="7" r="5.2" fill={status === "implemented" ? c : "none"} stroke={c} strokeWidth="1.5" />
          <path d="m4.7 7.2 1.6 1.6 3-3.3" fill="none" stroke={status === "implemented" ? "var(--surface)" : c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

/** The mark with its word. */
export const StatusLabel = ({ status }: { status: PageStatus }) => (
  <span className={styles.status}>
    <StatusMark status={status} />
    {status[0]!.toUpperCase() + status.slice(1)}
  </span>
);

/** How many things wait for the user. */
export const Count = ({ value, label }: { value: number; label?: string }) => (
  <span className={styles.count} title={label}>
    {value}
  </span>
);

/** What an agent is doing, by shape: a ring waits, an open circle turns while it works, a dash is silence, a tick has it. */
export function AgentMark({ state }: { state: "waiting" | "working" | "unread" | "read" | "open" }) {
  const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className={cx(styles.agentMark, styles[`agent-${state}`])}>
      {state === "waiting" && <circle cx="7" cy="7" r="3.6" {...stroke} />}
      {state === "working" && <path d="M11.2 9.4A4.8 4.8 0 1 1 11.2 4.6" {...stroke} />}
      {(state === "unread" || state === "open") && <path d="M2.5 7h9" {...stroke} />}
      {state === "read" && <path d="m2.8 7.4 2.8 2.8 5.6-6" {...stroke} />}
    </svg>
  );
}

/** Something is happening now: a dot waits for the user, a ring is an agent working. */
export const LiveDot = ({ who = "user", label, still }: { who?: "user" | "agent"; label?: string; /** Doesn't pulse, for lists with several. */ still?: boolean }) => <i className={cx(styles.live, who === "agent" && styles.agent, still && styles.still)} title={label} />;
