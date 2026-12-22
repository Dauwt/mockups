"use client";
/** The stage: one variation framed on its devices, or all of them, with the controls to move between them. */
import { useCallback, useState, useSyncExternalStore } from "react";
import type { Problem } from "@core/set.ts";
import type { Theme } from "@core/schema.ts";
import { useSetting } from "@/lib/settings.tsx";
import { useQuery } from "@/lib/use-query.ts";
import type { Verdict } from "@/lib/use-draft.ts";
import { Canvas } from "../canvas/canvas.tsx";
import { frameSize } from "../device-frame.tsx";
import { useComments } from "../comments/comments.tsx";
import { ModeHint } from "../comments/mode-hint.tsx";
import type { ShownDevice } from "../devices/shown.ts";
import { useDevices } from "../devices/use-devices.ts";
import { pack, packGroups, useSettledSize } from "./arrange.ts";
import { useBackdrop } from "./backdrop.ts";
import { Expansion } from "./expansion.tsx";
import { Frames, type Shown } from "./frames.tsx";
import { Overview, OVERVIEW_GAP } from "./overview.tsx";
import { Problems } from "./problems.tsx";
import { Rail, Tabs, type Thumbs } from "./switcher.tsx";
import { Toolbar, type View } from "./toolbar.tsx";
import { slotsOf } from "./slots.ts";
import styles from "./stage.module.css";
import { VariationInfo } from "./variation-info.tsx";

interface Props extends Omit<Shown, "chrome" | "display"> {
  vi: number;
  si: number;
  view: View;
  /** The same, but already where the user is going, for the controls. */
  at: { vi: number; si: number; view: View };
  reloadKey: number;
  problems: Problem[];
  thumbs: Thumbs | null;
  verdictOf: (id: string) => Verdict | undefined;
  onVariation: (i: number) => void;
  onState: (i: number) => void;
  onView: (view: View) => void;
  onTheme: (theme: Theme) => void;
}

/** Between devices, on screen; a caption fits in the vertical one. */
const CAPTION_GAP = { x: 28, y: 56 };
const GROUP_GAP = { x: 10, y: 10 };

const NARROW = "(max-width: 860px)";
const onNarrow = (changed: () => void) => {
  const media = matchMedia(NARROW);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
};

export function Stage({ refs, round, version, theme, vi, si, view, at, reloadKey, problems, thumbs, verdictOf, onVariation, onState, onView, onTheme }: Props) {
  const [chrome, switcher] = [useSetting("chrome"), useSetting("switcher")];
  const backdrop = useBackdrop();
  const comments = useComments();
  // A rail would take a third of a phone's width.
  const narrow = useSyncExternalStore(onNarrow, () => matchMedia(NARROW).matches, () => false);
  const variation = round.variations[vi]!;
  const state = variation.states[si]!;
  const devices = useDevices({ refs, round, state, query: useQuery() });
  const { slots, display } = devices;
  const several = round.variations.length > 1;
  const one = view === "one";
  const tabs = several && (narrow || switcher === "tabs");
  const rail = several && !tabs && one;
  const shown: Shown = { refs, round, version, theme, chrome, display };
  const switching = { ...shown, current: at.view === "one" ? at.vi : -1, verdictOf, onVariation };
  // The bottom holds the captions and the toolbar, the top the variation's name or the group labels.
  const inset = one ? { top: 52, right: 32, bottom: 108, left: rail ? 144 : 32 } : { top: 60, right: 40, bottom: 88, left: 40 };
  // The arrangement stays as it was while the canvas is expanded, so nothing moves but the camera.
  const [expanded, setExpanded] = useState(false);
  const exit = useCallback(() => setExpanded(false), []);
  const [area, { width, height }] = useSettledSize(expanded);
  const room = { width: Math.max(120, width - inset.left - inset.right), height: Math.max(120, height - inset.top - inset.bottom) };
  const sizes = (list: ShownDevice[]) => list.map((s) => frameSize(s.device, s.orientation, chrome, display));
  const placed = pack(sizes(slots), room, CAPTION_GAP);
  const all = round.variations.map((v) => (devices.chosen ? slots : slotsOf(round, v.states[0]!, display)));
  const grid = one ? null : packGroups(all.map(sizes), room, OVERVIEW_GAP, GROUP_GAP);
  // Stepping through variations and states keeps the zoom, unless the devices change.
  const fitKey = grid ? `all ${chrome} ${grid.columns} ${grid.groups.map((g) => g.key)}` : `one ${chrome} ${slots.map((s) => s.key)} ${placed.key}`;
  return (
    <>
      <Problems items={problems.map((p) => `${p.where} ${p.message}`)} />
      {tabs && <Tabs {...switching} />}
      <div ref={area} className={styles.area} data-expanded={expanded ? "" : undefined}>
        <Canvas
          {...backdrop}
          label={one ? variation.label : "All variations"}
          fitKey={fitKey}
          inset={inset}
          overlay={
            <>
              <ModeHint />
              {one && !comments?.marking && <VariationInfo variation={variation} state={state} named={!tabs} />}
              {rail && <Rail {...switching} thumbs={thumbs} />}
              <Expansion expanded={expanded} onExit={exit} />
              <Toolbar variation={round.variations[at.vi]!} si={at.si} view={at.view} several={several} theme={theme} devices={devices} onState={onState} onView={onView} onTheme={onTheme} />
            </>
          }
        >
          {!grid ? (
            <Frames key={`${variation.id}/${state.id}/${version}`} {...shown} variation={variation} state={state} devices={devices} placed={placed} reloadKey={reloadKey} expanded={expanded} onExpand={setExpanded} />
          ) : (
            <Overview {...shown} vi={vi} slots={all} grid={grid} verdictOf={verdictOf} onOpen={onVariation} />
          )}
        </Canvas>
      </div>
    </>
  );
}
