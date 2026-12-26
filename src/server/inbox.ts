/** What needs the user and what the agents are doing, across every set. The same on every page of the app. */
import { refKey, type SetRef } from "../core/library.ts";
import type { OpenRound, ProjectView } from "../core/views.ts";
import type { Waiter } from "./hub.ts";
import type { AgentInfo } from "./presence.ts";
import { paths } from "../core/urls.ts";

/**
 * - `waiting`: connected, until the user answers
 * - `working`: ran a command or changed a mockup in the last two minutes
 * - `unread`: the user answered and no agent has read it
 * - `read`: an agent has the answer and hasn't logged what it decided
 * - `open`: the same, answered before the app knew who read what
 */
export type AgentState = "waiting" | "working" | "unread" | "read" | "open";

export interface InboxAgent {
  state: AgentState;
  at: string;
  ref: SetRef;
  setName: string;
  branch: string | null;
  /** The round it is about. A working agent can be on any. */
  round: Pick<OpenRound, "page" | "pageTitle" | "round" | "roundTitle" | "roundName" | "version"> | null;
}
export interface Inbox {
  /** `listening`: an agent waits for this answer now. */
  yours: (OpenRound & { listening: boolean })[];
  agents: InboxAgent[];
}

const ORDER: AgentState[] = ["waiting", "working", "unread", "read", "open"];

export function buildInbox({ projects, awaiting, unhandled, waiters, working }: { projects: ProjectView[]; awaiting: OpenRound[]; unhandled: OpenRound[]; waiters: Waiter[]; working: (AgentInfo & { key: string })[] }): Inbox {
  const sets = new Map(projects.flatMap((p) => p.sets).map((s) => [refKey(s.ref), s]));
  const waiterOf = (o: OpenRound) => waiters.find((w) => w.key === refKey(o.ref) && w.page === o.page && w.round === o.round && w.version === o.version);
  const about = ({ page, pageTitle, round, roundTitle, roundName, version }: OpenRound) => ({ page, pageTitle, round, roundTitle, roundName, version });
  const agents: InboxAgent[] = [];
  for (const o of awaiting) {
    const w = waiterOf(o);
    if (w) agents.push({ state: "waiting", at: w.since, ref: o.ref, setName: o.setName, branch: w.agent?.branch ?? null, round: about(o) });
  }
  for (const a of working) {
    const set = sets.get(a.key);
    if (set) agents.push({ state: "working", at: a.at, ref: set.ref, setName: set.name, branch: a.branch, round: null });
  }
  for (const o of unhandled) {
    const state = o.readAt === undefined ? "open" : o.readAt === null ? "unread" : "read";
    agents.push({ state, at: o.readAt ?? o.at, ref: o.ref, setName: o.setName, branch: null, round: about(o) });
  }
  agents.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  return { yours: awaiting.map((o) => ({ ...o, listening: waiterOf(o) !== undefined })), agents };
}

/** What a dashboard for many tools shows of this one: the reviews that wait for the user, newest first. */
export function hubStatus({ yours, agents }: Inbox) {
  const name = (r: OpenRound) => `${r.pageTitle}, ${r.roundTitle}`;
  return {
    summary: yours.length ? `${yours.length} to review` : "Nothing to review",
    busy: agents.some((a) => a.state === "working"),
    needs_you: yours.map((r) => ({ id: `${refKey(r.ref)}/${r.page}/${r.round}/${r.version}`, title: `Review ${name(r)}`, text: r.listening ? `${r.setName}. An agent waits for it.` : r.setName, open: paths.target(r.ref, r.page, r.round) })),
  };
}
