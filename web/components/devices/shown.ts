/** A device with everything needed to draw it. Every view of a mockup gets its devices here, so they agree on sizes. */
import { freezeBrowser, pageArea, type PageArea } from "@core/display.ts";
import type { Device, DeviceSlot, Display, Orientation } from "@core/schema.ts";

export type Catalogue = Record<string, Device>;

export interface ShownDevice {
  /** `iphone-17:portrait`; unique on screen. */
  key: string;
  device: Device;
  orientation: Orientation;
  label: string;
  area: PageArea;
}

export const slotKey = (s: DeviceSlot) => `${s.device}:${s.orientation}`;

/** Slots nothing defines are left out. What the round froze wins over today's catalogue. */
export function showSlots(slots: DeviceSlot[], definitions: Catalogue, display: Display, catalogue: Catalogue | null = null): ShownDevice[] {
  return slots.flatMap((slot) => {
    const known = catalogue && Object.hasOwn(catalogue, slot.device) ? catalogue[slot.device] : undefined;
    const device = Object.hasOwn(definitions, slot.device) ? definitions[slot.device] : known && freezeBrowser(known);
    const area = device && pageArea(device, slot.orientation, display);
    return device && area ? [{ key: slotKey(slot), device, orientation: slot.orientation, label: slot.label ?? device.name, area }] : [];
  });
}
