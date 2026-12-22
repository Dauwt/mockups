import type { OpenRound, PageOk, PageView } from "@core/views.ts";

/** What has to happen next in a set: rounds waiting for the user, and answers waiting for an agent. */
export interface Open {
  awaiting: OpenRound[];
  unhandled: OpenRound[];
}
export type Turn = "user" | "agent" | null;

export const turnOf = (page: string, open: Open): Turn => (open.awaiting.some((o) => o.page === page) ? "user" : open.unhandled.some((o) => o.page === page) ? "agent" : null);
export const isDone = (p: PageOk) => p.status === "approved" || p.status === "implemented";

/** When something last happened to a page; empty when nothing was presented yet. */
export const lastAt = (p: PageOk) => p.rounds.flatMap((r) => r.versions.flatMap((v) => [v.presentedAt, v.answeredAt ?? ""])).reduce((a, b) => (a > b ? a : b), "");

/** What needs the user first, then the agents' turn, then open pages, then finished ones. Otherwise the set's own order. */
export function byUrgency(pages: PageOk[], open: Open): PageOk[] {
  const rank = (p: PageOk) => ({ user: 0, agent: 1, none: isDone(p) ? 3 : 2 })[turnOf(p.id, open) ?? "none"];
  return pages.toSorted((a, b) => rank(a) - rank(b));
}

export const readable = (pages: PageView[]) => pages.filter((p): p is PageOk => !("error" in p));
