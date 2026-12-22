"use client";
/**
 * The devices a round is looked at on: its own, or the ones chosen in the
 * picker, which live in the URL. Choosing never changes a file; `saveForSet`
 * and `addCustom` do.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { displayOf } from "@core/display.ts";
import type { SetRef } from "@core/library.ts";
import type { Device, DeviceSlot, Display, Orientation, ResolvedRound } from "@core/schema.ts";
import { devicesParam, parseDevicesParam } from "@core/urls.ts";
import { useFileChanges, useRpc, type Rpc } from "@/lib/client.tsx";
import { refKey } from "@/lib/ref.ts";
import { useSetting, useUpdateSettings } from "@/lib/settings.tsx";
import type { useQuery } from "@/lib/use-query.ts";
import { showSlots, type Catalogue, type ShownDevice } from "./shown.ts";

export interface DevicesView {
  slots: ShownDevice[];
  /** The mode to pass to `mockupUrl` and `DeviceFrame`. */
  display: Display;
  setDisplay: (display: Display) => void;
  /** Devices were chosen, so what is on screen isn't the round's own. */
  chosen: boolean;
  has: (device: string, orientation: Orientation) => boolean;
  add: (device: string, orientation: Orientation) => void;
  remove: (device: string, orientation?: Orientation) => void;
  /** Leaves only this one on screen. */
  only: (key: string) => void;
  /** Turns one to its other orientation, where it stands. */
  turn: (key: string) => void;
  reset: () => void;
  /** Makes the devices on screen the set's default. */
  saveForSet: () => Promise<void>;
  /** Adds a device to the set and shows it. */
  addCustom: (device: Device) => Promise<void>;
  /** Everything there is to choose from; `null` until `load` has run. */
  catalogue: Catalogue | null;
  load: () => void;
  error: string | null;
}

export const otherWay = (o: Orientation): Orientation => (o === "portrait" ? "landscape" : "portrait");

/** One request per set for the whole app, made when something first needs it. */
const loaded = new Map<string, Promise<Catalogue>>();
function loadCatalogue(rpc: Rpc, ref: SetRef): Promise<Catalogue> {
  const key = refKey(ref);
  let promise = loaded.get(key);
  if (!promise) {
    promise = rpc("devices.list", { ref });
    loaded.set(key, promise);
    promise.catch(() => loaded.delete(key));
  }
  return promise;
}

export function useDevices({ refs, round, state, query: { query, set: setQuery } }: { refs: SetRef; round: ResolvedRound; state: { devices: DeviceSlot[] }; query: ReturnType<typeof useQuery> }): DevicesView {
  const rpc = useRpc();
  const setSettings = useUpdateSettings();
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { project, set } = refs;

  const load = useCallback(() => {
    loadCatalogue(rpc, { project, set }).then(
      (value) => {
        setCatalogue(value);
        setError(null);
      },
      (err: Error) => setError(err.message),
    );
  }, [rpc, project, set]);
  useFileChanges(refs, (changed) => {
    if (!changed.some((path) => path.startsWith("devices/"))) return;
    loaded.delete(refKey(refs));
    if (catalogue) load();
  });

  const param = query.get("devices");
  const asked = useMemo(() => parseDevicesParam(param), [param]);
  const definitions = round.deviceDefinitions;
  // The first paint needs no request unless the link names a device the round doesn't have.
  const missing = asked?.some((s) => !definitions[s.device]) ?? false;
  useEffect(() => {
    if (missing && !catalogue) load();
  }, [missing, catalogue, load]);

  const display = displayOf(round, useSetting("display"));
  const { slots, chosen } = useMemo(() => {
    const resolve = (list: DeviceSlot[]) => showSlots(list, definitions, display, catalogue);
    const wanted = asked ? resolve(asked) : [];
    // A link that names nothing known falls back to the round's own; while the catalogue loads, nothing is shown instead.
    if (wanted.length || (missing && !catalogue && !error)) return { slots: wanted, chosen: true };
    return { slots: resolve(state.devices), chosen: false };
  }, [asked, catalogue, definitions, display, missing, error, state.devices]);

  const show = (next: DeviceSlot[]) => {
    const own = devicesParam(state.devices);
    const text = devicesParam(next);
    setQuery({ devices: text === own || !next.length ? null : text });
  };
  const current = (): DeviceSlot[] => slots.map((s) => ({ device: s.device.id, orientation: s.orientation }));
  const has = (device: string, orientation: Orientation) => slots.some((s) => s.key === `${device}:${orientation}`);

  return {
    slots,
    display,
    setDisplay: (value) => setSettings({ display: value === displayOf(round) ? null : value }),
    chosen,
    has,
    add: (device, orientation) => {
      if (!has(device, orientation)) show([...current(), { device, orientation }]);
    },
    remove: (device, orientation) => {
      const next = current().filter((s) => s.device !== device || (orientation && s.orientation !== orientation));
      if (next.length) show(next);
    },
    only: (key) => show(slots.filter((s) => s.key === key).map((s) => ({ device: s.device.id, orientation: s.orientation }))),
    turn: (key) =>
      show(
        slots.flatMap((s) => {
          if (s.key !== key) return [{ device: s.device.id, orientation: s.orientation }];
          const orientation = otherWay(s.orientation);
          return has(s.device.id, orientation) ? [] : [{ device: s.device.id, orientation }];
        }),
      ),
    reset: () => setQuery({ devices: null }),
    saveForSet: async () => void (await rpc("set.update", { ref: refs, devices: current() })),
    addCustom: async (device) => {
      await rpc("devices.add", { ref: refs, definition: device });
      loaded.delete(refKey(refs));
      setCatalogue(await loadCatalogue(rpc, refs));
      show([...current(), { device: device.id, orientation: device.orientations.portrait ? "portrait" : "landscape" }]);
    },
    catalogue,
    load,
    error,
  };
}
