"use client";
import { paths } from "@core/urls.ts";
import type { Cover, OpenRound } from "@core/views.ts";
import { Ago } from "../ago.tsx";
import { PreviewCard } from "./preview-card.tsx";

/** A round someone has to act on. */
export function RoundRow({ open, cover, turn, showSet }: { open: OpenRound; cover: Cover | undefined; turn: "user" | "agent"; showSet?: boolean }) {
  return (
    <PreviewCard row refs={open.ref} href={paths.target(open.ref, open.page, open.round)} cover={cover} title={open.pageTitle} detail={`${showSet ? `${open.setName} · ` : ""}${open.roundTitle} v${open.version}`} state={{ who: turn, label: turn === "user" ? "Review" : "Answered" }}>
      <Ago at={open.at} />
    </PreviewCard>
  );
}
