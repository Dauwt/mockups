"use client";
/** The rarely changed choices about how mockups are shown. All of them are remembered. */
import type { Display } from "@core/schema.ts";
import { BACKDROPS, type Backdrop } from "@/lib/settings-shared.ts";
import { useSetting, useUpdateSettings } from "@/lib/settings.tsx";
import { DisplaySwitch } from "../devices/display-switch.tsx";
import { IconButton } from "../ui/button.tsx";
import { Kbd } from "../ui/kbd.tsx";
import { Popover } from "../ui/menu.tsx";
import { Segmented } from "../ui/segmented.tsx";
import styles from "./view-options.module.css";

const ENTRIES = Object.entries(BACKDROPS) as [Backdrop, (typeof BACKDROPS)[Backdrop]][];

export function ViewOptions({ switcher = false, display }: { /** Offers the display mode here, where no device picker has it. */ display?: Display; /** Offers the choice between rail and tabs. */ switcher?: boolean }) {
  const [backdrop, chrome, switching] = [useSetting("backdrop"), useSetting("chrome"), useSetting("switcher")];
  const set = useUpdateSettings();
  return (
    <Popover label="View options" align="end" className={styles.panel} trigger={(props) => <IconButton {...props} icon="sliders" label="View options" />}>
      <div className={styles.title}>
        Backdrop <Kbd>B</Kbd>
      </div>
      <div className={styles.swatches} role="group" aria-label="Backdrop">
        {ENTRIES.map(([id, { name, color }]) => (
          <button key={id} type="button" aria-pressed={id === backdrop} onClick={() => set({ backdrop: id })}>
            <i style={{ background: color ?? "var(--bg)" }} />
            {id === "auto" ? "Theme" : name}
          </button>
        ))}
      </div>
      <div className={styles.row}>
        Device frames
        <Segmented
          label="Device frames"
          value={chrome ? "show" : "hide"}
          options={[
            { value: "show", label: "Show" },
            { value: "hide", label: "Hide" },
          ]}
          onChange={(v) => set({ chrome: v === "show" })}
        />
      </div>
      {display && (
        <div className={styles.row}>
          Show pages in
          <DisplaySwitch value={display} onChange={(value) => set({ display: value })} />
        </div>
      )}
      {switcher && (
        <div className={styles.row}>
          Variations
          <Segmented
            label="How variations are switched"
            value={switching}
            options={[
              { value: "rail", label: "Rail" },
              { value: "tabs", label: "Tabs" },
            ]}
            onChange={(v) => set({ switcher: v })}
          />
        </div>
      )}
    </Popover>
  );
}
