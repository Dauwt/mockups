"use client";
/** Every variation of a round as a group of devices, to compare them at a glance. Belongs in a `Canvas`. */
import { mockupUrl } from "@core/urls.ts";
import { useContentOrigin } from "@/lib/client.tsx";
import type { Verdict } from "@/lib/use-draft.ts";
import { CanvasFrame } from "../canvas/canvas.tsx";
import { DeviceFrame } from "../device-frame.tsx";
import type { ShownDevice } from "../devices/shown.ts";
import type { Grid } from "./arrange.ts";
import type { Shown } from "./frames.tsx";
import { themeFor } from "./labels.ts";
import styles from "./overview.module.css";
import { VerdictMark } from "./verdict.tsx";

/** Space between groups on screen; the label needs the vertical one. */
export const OVERVIEW_GAP = { x: 52, y: 74 };

export function Overview({ refs, round, version, theme, chrome, display, vi, slots, grid, verdictOf, onOpen }: Shown & { vi: number; /** The devices of each variation. */ slots: ShownDevice[][]; /** Where everything goes. */ grid: Grid; verdictOf: (id: string) => Verdict | undefined; onOpen: (i: number) => void }) {
  const origin = useContentOrigin(refs);
  return (
    <div className={styles.overview} style={{ gridTemplateColumns: `repeat(${grid.columns}, max-content)`, gap: `${OVERVIEW_GAP.y / grid.scale}px ${OVERVIEW_GAP.x / grid.scale}px` }}>
      {round.variations.map((v, i) => {
        const state = v.states[0]!;
        const placed = grid.groups[i]!;
        const frameTheme = themeFor(state, theme);
        return (
          <section key={v.id} className={styles.group} aria-label={v.label} aria-current={i === vi || undefined}>
            <div className={styles.label}>
              <button type="button" onClick={() => onOpen(i)}>
                {v.label}
              </button>
              <VerdictMark verdict={verdictOf(v.id)} />
              {v.states.length > 1 && <small>{v.states.length} states</small>}
            </div>
            <CanvasFrame id={`all-${v.id}`} label={v.label} onOpen={() => onOpen(i)}>
              <div className={styles.devices} style={{ width: placed.width, height: placed.height }}>
                {slots[i]!.map(({ key, device, orientation }, n) => {
                  const src = mockupUrl({ origin, ref: refs, round, version, file: v.file, query: state.query, device, orientation, display, theme: frameTheme });
                  return (
                    <div key={key} style={placed.at[n]}>
                      <DeviceFrame device={device} orientation={orientation} src={src} theme={frameTheme} chrome={chrome} display={display} frameId={`all-${v.id}-${key}`} />
                    </div>
                  );
                })}
              </div>
            </CanvasFrame>
          </section>
        );
      })}
    </div>
  );
}
