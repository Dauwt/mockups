"use client";
/** What can be done with the device the user clicked. Floats over it while it is active. */
import type { ReactElement } from "react";
import { CanvasFloat, useCanvas } from "../canvas/canvas.tsx";
import { useComments } from "../comments/comments.tsx";
import type { ShownDevice } from "../devices/shown.ts";
import { otherWay, type DevicesView } from "../devices/use-devices.ts";
import { IconButton } from "../ui/button.tsx";
import { Menu, MenuItem, MenuLine } from "../ui/menu.tsx";

interface Props {
  /** The device's `CanvasFrame`. */
  id: string;
  slot: ShownDevice;
  devices: DevicesView;
  /** What the mockup shows now, as a page of its own. */
  href: string;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  onReload: () => void;
}

export function DeviceMenu({ id, slot, devices, href, expanded, onExpand, onReload }: Props): ReactElement {
  const { focus, leave } = useCanvas();
  const comments = useComments();
  const alone = devices.slots.length === 1;
  const other = otherWay(slot.orientation);
  return (
    <CanvasFloat id={id} label={slot.label}>
      <IconButton icon="focus" label="Focus (double click)" side="top" onClick={() => focus(id)} />
      {comments && <IconButton icon="comment" label="Comment" shortcut="C" side="top" onClick={() => comments.setMarking(true)} />}
      <IconButton icon={expanded ? "collapse" : "expand"} label={expanded ? "Back to the review" : "Expand"} side="top" onClick={() => onExpand(!expanded)} />
      {slot.device.orientations[other] && <IconButton icon="rotate" label={`Turn to ${other}`} side="top" onClick={() => devices.turn(slot.key)} />}
      <IconButton icon="external" label="Open in a new tab" side="top" onClick={() => window.open(href, "_blank", "noreferrer")} />
      <Menu label="More" align="end" trigger={(props) => <IconButton {...props} icon="more" label="More" side="top" />}>
        <MenuItem icon="reload" onSelect={onReload}>
          Reload the mockup
        </MenuItem>
        <MenuItem icon="device" disabled={alone} onSelect={() => devices.only(slot.key)}>
          Show only this device
        </MenuItem>
        {devices.chosen && (
          <MenuItem icon="restore" onSelect={devices.reset}>
            Show the round&apos;s devices
          </MenuItem>
        )}
        <MenuLine />
        <MenuItem icon="minus" disabled={alone} onSelect={() => devices.remove(slot.device.id, slot.orientation)}>
          Take off the canvas
        </MenuItem>
      </Menu>
      <IconButton icon="close" label="Done" shortcut="Esc" side="top" onClick={leave} />
    </CanvasFloat>
  );
}
