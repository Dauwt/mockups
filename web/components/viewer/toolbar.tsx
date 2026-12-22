"use client";
/** The bar at the bottom of the canvas: which state, one or all variations, the devices, the mockups' theme and the zoom. */
import { commentCount } from "@core/comment.ts";
import type { ResolvedVariation, Theme } from "@core/schema.ts";
import { ZoomControls } from "../canvas/canvas.tsx";
import { useComments } from "../comments/comments.tsx";
import { CommentCount } from "../comments/pin.tsx";
import { DevicePicker } from "../devices/device-picker.tsx";
import type { DevicesView } from "../devices/use-devices.ts";
import { IconButton } from "../ui/button.tsx";
import { MenuItem } from "../ui/menu.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { Picker } from "./picker.tsx";
import styles from "./toolbar.module.css";

export type View = "one" | "all";

interface Props {
  variation: ResolvedVariation;
  si: number;
  view: View;
  /** There are other variations to see. */
  several: boolean;
  theme: Theme;
  devices: DevicesView;
  onState: (i: number) => void;
  onView: (view: View) => void;
  onTheme: (theme: Theme) => void;
}

export function Toolbar({ variation, si, view, several, theme, devices, onState, onView, onTheme }: Props) {
  const { states } = variation;
  const comments = useComments();
  const elsewhere = comments ? comments.count(variation.id) - comments.count(variation.id, states[si]!.id) : 0;
  const step = (by: number) => onState((si + by + states.length) % states.length);
  return (
    <div className={styles.dock}>
      <div className={styles.bar} data-glide role="toolbar" aria-label="Canvas">
        {view === "one" && states.length > 1 && (
          <div className={styles.states}>
            <IconButton icon="chevronLeft" label="Previous state" shortcut="↑" side="top" onClick={() => step(-1)} />
            <Picker className={styles.state} label="State" value={states[si]!.label} detail={
                <>
                  {si + 1} of {states.length}
                  {elsewhere > 0 && <CommentCount count={elsewhere} label={`${commentCount(elsewhere)} in other states`} />}
                </>
              } side="top" align="center">
              {states.map((s, i) => (
                <MenuItem key={s.id} checked={i === si} hint={comments && <CommentCount count={comments.count(variation.id, s.id)} />} onSelect={() => onState(i)}>
                  {s.label}
                </MenuItem>
              ))}
            </Picker>
            <IconButton icon="chevronRight" label="Next state" shortcut="↓" side="top" onClick={() => step(1)} />
          </div>
        )}
        {several && (
          <Segmented
            label="Variations shown"
            value={view}
            options={[
              { value: "one", label: "One" },
              { value: "all", label: "All" },
            ]}
            onChange={onView}
          />
        )}
        {comments && (
          <div className={styles.comments}>
            <IconButton icon="comment" label={comments.marking ? "Stop commenting" : "Comment on the mockup"} shortcut="C" side="top" aria-pressed={comments.marking} onClick={() => comments.setMarking(!comments.marking)} />
            {comments.list.length > 0 && <IconButton icon={comments.hidden ? "eyeOff" : "eye"} label={comments.hidden ? "Show the comments" : "Hide the comments"} shortcut="H" side="top" aria-pressed={comments.hidden} onClick={() => comments.setHidden(!comments.hidden)} />}
          </div>
        )}
        <div className={styles.devices}>
          <DevicePicker devices={devices} side="top" align="center" />
        </div>
        <ThemeToggle theme={theme} onTheme={onTheme} side="top" />
        <ZoomControls side="top" />
      </div>
    </div>
  );
}

/** The theme inside the mockups, not the app's. */
export function ThemeToggle({ theme, onTheme, side }: { theme: Theme; onTheme: (theme: Theme) => void; side: "top" | "bottom" }) {
  const other = theme === "dark" ? "light" : "dark";
  return <IconButton icon={theme === "dark" ? "moon" : "sun"} label={`Show mockups in ${other}`} shortcut="T" side={side} onClick={() => onTheme(other)} />;
}
