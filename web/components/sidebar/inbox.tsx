"use client";
/** The row at the bottom of the sidebar: what needs the user, what the agents do, and the panel with both in full. */
import { useState } from "react";
import { paths } from "@core/urls.ts";
import type { InboxAgent } from "@server/inbox.ts";
import { useInbox } from "@/lib/inbox.tsx";
import { Ago } from "../ago.tsx";
import { NavLink } from "../nav-link.tsx";
import { IconButton } from "../ui/button.tsx";
import { cx } from "../ui/cx.ts";
import { Icon } from "../ui/icon.tsx";
import { Popover, useClosePopover } from "../ui/menu.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { AgentMark, Count, LiveDot } from "../ui/status.tsx";
import { useShell } from "./app-shell.tsx";
import styles from "./inbox.module.css";
import { SidebarButton } from "./item.tsx";

const SAYS: Record<InboxAgent["state"], string> = {
  waiting: "Waiting for your answer",
  working: "Working",
  unread: "Hasn't read your answer",
  read: "Has your answer",
  open: "Not acted on yet",
};
const agentsAre = (n: number, what: string) => `${n} agent${n === 1 ? "" : "s"} ${what}`;

export function Inbox() {
  const { yours, agents } = useInbox();
  const { collapsed } = useShell();
  const count = (state: InboxAgent["state"]) => agents.filter((a) => a.state === state).length;
  const [working, waiting, unread] = [count("working"), count("waiting"), count("unread")];
  const about = working ? agentsAre(working, "working") : waiting ? agentsAre(waiting, "waiting") : unread ? `${unread} unread` : null;
  const label = yours.length ? `${yours.length} for you` : working ? agentsAre(working, "working") : unread ? `${unread} answer${unread === 1 ? "" : "s"} not read` : "All caught up";
  const mark = yours.length ? collapsed ? <Count value={yours.length} /> : <LiveDot still /> : working ? <AgentMark state="working" /> : unread ? <AgentMark state="unread" /> : <Icon name="check" size={14} />;
  return (
    <Popover
      label="Inbox"
      side={collapsed ? "right" : "top"}
      align={collapsed ? "end" : "start"}
      className={styles.panel}
      trigger={(props) => <SidebarButton {...props} mark={mark} label={label} tip={collapsed ? [label, yours.length && about].filter(Boolean).join(" · ") : undefined} end={yours.length > 0 && about && <small className={styles.about}>{about}</small>} quiet={!yours.length && !working && !unread} />}
    >
      <Panel />
    </Popover>
  );
}

function Panel() {
  const { yours, agents, notifications, setNotifications } = useInbox();
  const close = useClosePopover();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <div className={styles.lists}>
        <section aria-label="Your turn">
          <h2>Your turn</h2>
          {yours.map((o, i) => (
            <NavLink key={`${o.ref.project}/${o.ref.set}/${o.page}`} className={cx(styles.row, i === 0 && styles.first)} href={paths.target(o.ref, o.page, o.round)} onClick={close}>
              <LiveDot still />
              <b>{o.pageTitle}</b>
              <Ago at={o.at} />
              <span>
                {o.listening && "Agent waiting · "}
                {o.setName} · {o.roundName} v{o.version}
              </span>
              {i === 0 && <em>Review</em>}
            </NavLink>
          ))}
          {!yours.length && <p>Nothing needs your review.</p>}
        </section>
        <section aria-label="Agents">
          <h2>Agents</h2>
          {agents.map((a) => (
            <AgentRow key={`${a.state} ${a.ref.project}/${a.ref.set} ${a.round?.page ?? a.branch}`} agent={a} />
          ))}
          {!agents.length && <p>No agent is working or waiting.</p>}
        </section>
      </div>
      <div className={styles.setting}>
        <span>{error ?? "Desktop notifications"}</span>
        <Segmented
          label="Desktop notifications"
          value={notifications ? "on" : "off"}
          options={[
            { value: "on", label: "On" },
            { value: "off", label: "Off" },
          ]}
          onChange={(v) => setNotifications(v === "on").then(() => setError(null), (e: Error) => setError(e.message))}
        />
      </div>
    </>
  );
}

function AgentRow({ agent: { state, at, ref, setName, branch, round } }: { agent: InboxAgent }) {
  const close = useClosePopover();
  const [copied, setCopied] = useState(false);
  const orphan = round && (state === "unread" || state === "open");
  const copy = async () => {
    if (!round) return;
    const target = `${round.page}/${round.round}`;
    await navigator.clipboard.writeText(`I answered "${round.pageTitle} · ${round.roundTitle}" v${round.version} in mockups. Run \`mockups use ${ref.project}/${ref.set}\`, read my feedback with \`mockups feedback ${target} --version ${round.version}\`, and continue from it.`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className={styles.agent}>
      <NavLink className={styles.row} href={round ? paths.target(ref, round.page, round.round) : paths.set(ref)} onClick={close}>
        <AgentMark state={state} />
        <b>{SAYS[state]}</b>
        {!orphan && <Ago at={at} />}
        <span>
          {round ? `${round.pageTitle} · ${round.roundName}` : setName}
          {state === "working" && branch && ` · ${branch}`}
          {orphan && (
            <>
              {" · "}
              <Ago at={at} />
            </>
          )}
        </span>
      </NavLink>
      {orphan && <IconButton icon={copied ? "check" : "copy"} label={copied ? "Copied" : "Copy a prompt that sends an agent to it"} side="top" onClick={copy} />}
    </div>
  );
}
