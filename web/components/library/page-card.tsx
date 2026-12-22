"use client";
import type { SetRef } from "@core/library.ts";
import type { PageOk } from "@core/views.ts";
import { pageHref } from "@/lib/links.ts";
import { Ago } from "../ago.tsx";
import { StatusLabel } from "../ui/status.tsx";
import { lastAt, type Turn } from "./page-order.ts";
import { PreviewCard } from "./preview-card.tsx";

const TURN = { user: "Waiting for you", agent: "With the agent" };

/** A page of a set. */
export function PageCard({ refs, page, turn }: { refs: SetRef; page: PageOk; turn: Turn }) {
  const at = lastAt(page);
  return (
    <PreviewCard refs={refs} href={pageHref(refs, page)} cover={page.cover} title={page.title} state={turn && { who: turn, label: TURN[turn] }}>
      {!turn && <StatusLabel status={page.status} />}
      {page.rounds.length === 1 ? "1 round" : `${page.rounds.length || "No"} rounds`}
      {at && <Ago at={at} />}
    </PreviewCard>
  );
}
