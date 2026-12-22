"use client";
import { paths } from "@core/urls.ts";
import type { SetSummary } from "@core/views.ts";
import type { AgentInfo } from "@server/presence.ts";
import { Ago } from "./ago.tsx";
import { PreviewCard } from "./library/preview-card.tsx";

/** A mockup set, shown by its latest page. */
export function SetCard({ set, project, agent }: { set: SetSummary; project?: string; agent?: AgentInfo | undefined }) {
  const state = set.awaiting ? ({ who: "user", label: `${set.awaiting} waiting for you` } as const) : agent ? ({ who: "agent", label: "Agent working" } as const) : null;
  return (
    <PreviewCard refs={set.ref} href={paths.set(set.ref)} cover={set.cover} title={set.name} state={state}>
      {project}
      {set.error ? "Can't be read" : set.pages ? `${set.approved} of ${set.pages} approved` : "No pages yet"}
      <Ago at={set.lastActivity} />
    </PreviewCard>
  );
}
