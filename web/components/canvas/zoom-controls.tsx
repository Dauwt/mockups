"use client";
import { Button, IconButton } from "../ui/button.tsx";
import { Kbd } from "../ui/kbd.tsx";
import { Menu, MenuItem, MenuLine } from "../ui/menu.tsx";
import type { Side } from "../ui/place.ts";
import { Tooltip } from "../ui/tooltip.tsx";
import { useCanvas } from "./canvas.tsx";
import styles from "./zoom-controls.module.css";

const LEVELS = [0.5, 1, 2];

/** Zoom out, the level with a menu, zoom in. For a canvas's overlay; `side` is where its menu and tooltips open. */
export function ZoomControls({ side = "top" }: { side?: Side }) {
  const { scale, zoomIn, zoomOut, zoomTo, fit } = useCanvas();
  const percent = Math.round(scale * 100);
  return (
    <div className={styles.zoom} role="group" aria-label="Zoom">
      <IconButton icon="minus" label="Zoom out" shortcut="−" side={side} onClick={zoomOut} />
      <Menu
        label="Zoom"
        side={side}
        align="center"
        trigger={(props) => (
          <Tooltip label="Zoom level" side={side}>
            <Button {...props} variant="ghost" className={styles.level} aria-label={`Zoom level, ${percent}%`}>
              {/* Nothing until the first fit. */}
              {percent > 0 && `${percent}%`}
            </Button>
          </Tooltip>
        )}
      >
        <MenuItem icon="fit" hint={<Kbd>0</Kbd>} onSelect={fit}>
          Fit
        </MenuItem>
        <MenuLine />
        {LEVELS.map((level) => (
          <MenuItem key={level} checked={percent === level * 100} hint={level === 1 && <Kbd>⇧ 0</Kbd>} onSelect={() => zoomTo(level)}>
            {level * 100}%
          </MenuItem>
        ))}
      </Menu>
      <IconButton icon="plus" label="Zoom in" shortcut="+" side={side} onClick={zoomIn} />
    </div>
  );
}
