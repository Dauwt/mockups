"use client";
/** The two ways to move between the variations of a round: a rail of pictures over the canvas, or tabs above it. */
import { useEffect, useRef } from "react";
import type { Display, ResolvedVariation } from "@core/schema.ts";
import type { Pictures } from "@core/views.ts";
import { mockupUrl } from "@core/urls.ts";
import { useContentOrigin } from "@/lib/client.tsx";
import type { Verdict } from "@/lib/use-draft.ts";
import { useComments } from "../comments/comments.tsx";
import { CommentCount } from "../comments/pin.tsx";
import { MiniFrame } from "../mini-frame.tsx";
import { Tooltip } from "../ui/tooltip.tsx";
import type { Shown } from "./frames.tsx";
import { splitLabel, themeFor } from "./labels.ts";
import { slotsOf } from "./slots.ts";
import styles from "./switcher.module.css";
import { VerdictMark } from "./verdict.tsx";

interface Props extends Shown {
  /** Index of the variation on screen; -1 when all of them are. */
  current: number;
  verdictOf: (id: string) => Verdict | undefined;
  onVariation: (i: number) => void;
}

/** Pictures by variation, made in one display mode. */
export interface Thumbs {
  display: Display;
  of: Record<string, Pictures>;
}

/** Keeps the current one in view when there are more than fit. */
function useCurrentInView(current: number) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // Newer browsers return a promise here, which an effect must not return.
    void ref.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
  return ref;
}

export function Rail({ current, verdictOf, onVariation, thumbs, ...shown }: Props & { thumbs: Thumbs | null }) {
  const comments = useComments();
  const ref = useCurrentInView(current);
  return (
    <nav ref={ref} className={styles.rail} data-glide aria-label="Variations">
      {shown.round.variations.map((v, i) => (
        <Tooltip key={v.id} label={v.label} side="right">
          <button type="button" className={styles.thumb} aria-label={v.label} aria-current={i === current || undefined} onClick={() => onVariation(i)}>
            <Thumb {...shown} variation={v} pictures={thumbs?.display === shown.display ? thumbs.of[v.id] : undefined} />
            <span className={styles.letter}>
              {splitLabel(v)[0]}
              <CommentCount className={styles.comments} count={comments?.count(v.id) ?? 0} />
              <VerdictMark verdict={verdictOf(v.id)} size={12} />
            </span>
          </button>
        </Tooltip>
      ))}
    </nav>
  );
}

function Thumb({ refs, round, version, theme, display, variation, pictures }: Shown & { variation: ResolvedVariation; pictures: Pictures | undefined }) {
  const origin = useContentOrigin(refs);
  const state = variation.states[0]!;
  const slot = slotsOf(round, state, display)[0];
  if (!slot) return null;
  const src = mockupUrl({ origin, ref: refs, round, version, file: variation.file, query: state.query, device: slot.device, orientation: slot.orientation, display, theme: themeFor(state, theme) });
  return (
    <span className={styles.picture}>
      <MiniFrame viewport={slot.area.page} src={src} picture={pictures?.[themeFor(state, theme)]} />
    </span>
  );
}

export function Tabs({ round, current, verdictOf, onVariation }: Props) {
  const comments = useComments();
  const ref = useCurrentInView(current);
  return (
    <nav ref={ref} className={styles.tabs} aria-label="Variations">
      {round.variations.map((v, i) => (
        <button key={v.id} type="button" className={styles.tab} data-glide title={v.label} aria-current={i === current || undefined} onClick={() => onVariation(i)}>
          <span>{v.label}</span>
          <CommentCount count={comments?.count(v.id) ?? 0} />
          <VerdictMark verdict={verdictOf(v.id)} size={13} />
        </button>
      ))}
    </nav>
  );
}
