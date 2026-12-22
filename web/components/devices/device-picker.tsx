"use client";
/** Chooses the devices a round is looked at on. Opened from a button; see `useDevices` for what each action does. */
import { useEffect, useMemo, useState } from "react";
import { pageArea } from "@core/display.ts";
import type { Device, Display, Orientation } from "@core/schema.ts";
import { Button } from "../ui/button.tsx";
import { cx } from "../ui/cx.ts";
import { Icon } from "../ui/icon.tsx";
import { Popover } from "../ui/menu.tsx";
import { CustomDeviceForm } from "./custom-device-form.tsx";
import { DeviceOutline } from "./device-outline.tsx";
import { DisplaySwitch } from "./display-switch.tsx";
import styles from "./device-picker.module.css";
import type { DevicesView } from "./use-devices.ts";

const GROUPS = [
  ["phone", "Phones"],
  ["tablet", "Tablets"],
  ["laptop", "Laptops"],
  ["desktop", "Desktops"],
] as const;
const ORIENTATIONS: Orientation[] = ["portrait", "landscape"];
/** Each group has one scale, so its devices compare with each other. */
const SCALE: Record<Device["kind"], number> = { phone: 0.034, tablet: 0.024, laptop: 0.02, desktop: 0.0125 };

export function DevicePicker({ devices, side = "bottom", align = "end" }: { devices: DevicesView; side?: "top" | "bottom"; align?: "start" | "center" | "end" }) {
  const count = devices.slots.length;
  const only = count === 1 ? devices.slots[0]!.label : `${count} devices`;
  return (
    <Popover
      label="Devices"
      side={side}
      align={align}
      className={styles.panel}
      trigger={(props) => (
        <Button {...props} variant="ghost" icon="device" aria-label={`Devices: ${only}`}>
          <span className={styles.trigger}>{only}</span>
          <Icon name="chevronDown" size={13} />
        </Button>
      )}
    >
      <Panel devices={devices} />
    </Popover>
  );
}

function Panel({ devices }: { devices: DevicesView }) {
  const [making, setMaking] = useState(false);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState<"idle" | "busy" | "done">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const { catalogue, load, slots, display } = devices;
  useEffect(load, [load]);
  // Saying "saved" only holds for what was on screen then.
  const shown = slots.map((s) => s.key).join();
  useEffect(() => setSaving("idle"), [shown]);

  const groups = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const found = Object.values(catalogue ?? {}).filter((d) => {
      const text = `${d.name} ${d.id} ${d.kind} ${d.platform} ${Object.values(d.orientations).map((o) => `${o.viewport.width}x${o.viewport.height}`).join(" ")}`.toLowerCase();
      return words.every((w) => text.includes(w.replace("×", "x")));
    });
    return GROUPS.map(([kind, title]) => ({ title, devices: found.filter((d) => d.kind === kind).sort((a, b) => (b.custom ? 9999 : (b.year ?? 0)) - (a.custom ? 9999 : (a.year ?? 0)) || a.name.localeCompare(b.name)) })).filter((g) => g.devices.length);
  }, [catalogue, search]);

  if (making) return <CustomDeviceForm catalogue={catalogue ?? {}} onAdd={devices.addCustom} onClose={() => setMaking(false)} />;

  const save = async () => {
    setSaving("busy");
    setProblem(null);
    try {
      await devices.saveForSet();
      setSaving("done");
    } catch (err) {
      setSaving("idle");
      setProblem((err as Error).message);
    }
  };

  return (
    <>
      <div className={styles.top}>
        <div className={styles.heading}>
          <b>On screen</b>
          {devices.chosen && (
            <button type="button" className={styles.link} onClick={devices.reset}>
              Reset to the round&apos;s
            </button>
          )}
        </div>
        <ul className={styles.chips} aria-label="On screen">
          {slots.map((s) => (
            <li key={s.key} className={styles.chip}>
              <span className={styles.chipName}>{s.label}</span>
              <span className={styles.chipTurn}>{s.orientation}</span>
              <button type="button" disabled={slots.length === 1} onClick={() => devices.remove(s.device.id, s.orientation)} aria-label={`Remove ${s.label}, ${s.orientation}`}>
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
        <div className={styles.mode}>
          Show pages in
          <DisplaySwitch value={display} onChange={devices.setDisplay} />
        </div>
        <label className={styles.search}>
          <Icon name="search" size={14} />
          <input autoFocus type="text" placeholder="Search by name or size" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search devices" />
        </label>
      </div>

      <div className={styles.list}>
        {devices.error && !catalogue ? (
          <p className={styles.empty}>
            The devices can&apos;t be loaded: {devices.error}{" "}
            <button type="button" className={styles.link} onClick={load}>
              Try again
            </button>
          </p>
        ) : !catalogue ? (
          <p className={styles.empty}>Loading devices…</p>
        ) : groups.length ? (
          groups.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h3>{g.title}</h3>
              {g.devices.map((d) => (
                <Row key={d.id} device={d} display={display} devices={devices} />
              ))}
            </section>
          ))
        ) : (
          <p className={styles.empty}>No device matches &ldquo;{search}&rdquo;. You can describe it as a custom device.</p>
        )}
      </div>

      <div className={styles.foot}>
        <Button variant="ghost" icon="plus" disabled={!catalogue} onClick={() => setMaking(true)}>
          Custom device
        </Button>
        <span className={styles.spacer} />
        <Button disabled={!devices.chosen || saving !== "idle"} onClick={save} title="Rounds without devices of their own will use these from now on. Presented versions don't change.">
          {saving === "done" ? "Saved for this set" : "Use for this set"}
        </Button>
        {problem && (
          <p role="alert" className={styles.problem}>
            {problem}
          </p>
        )}
      </div>
    </>
  );
}

function Row({ device, display, devices }: { device: Device; display: Display; devices: DevicesView }) {
  const available = ORIENTATIONS.filter((o) => device.orientations[o]);
  const on = available.filter((o) => devices.has(device.id, o));
  const first = on[0] ?? available[0]!;
  const area = pageArea(device, first, display)!;
  const last = devices.slots.length === 1;
  const only = devices.slots.every((s) => s.device.id === device.id);
  return (
    <div className={cx(styles.row, on.length > 0 && styles.on)}>
      <button type="button" className={styles.pick} aria-pressed={on.length > 0} disabled={on.length > 0 && only} onClick={() => (on.length ? devices.remove(device.id) : devices.add(device.id, first))}>
        <span className={styles.outline}>
          <DeviceOutline device={device} orientation={first} scale={SCALE[device.kind]} />
        </span>
        <span className={styles.text}>
          <span className={styles.name}>{device.name}</span>
          <span className={styles.size}>
            {area.screen.width} × {area.screen.height}
            {area.display === "browser" && ` · page ${area.page.width} × ${area.page.height}`}
            {device.custom && " · Custom"}
          </span>
        </span>
      </button>
      <span className={styles.turns} role="group" aria-label={`${device.name} orientation`}>
        {available.map((o) => {
          const shown = on.includes(o);
          return (
            <button key={o} type="button" aria-pressed={shown} aria-label={`${o === "portrait" ? "Portrait" : "Landscape"}`} title={o === "portrait" ? "Portrait" : "Landscape"} disabled={shown && last} onClick={() => (shown ? devices.remove(device.id, o) : devices.add(device.id, o))}>
              <i data-turn={o} />
            </button>
          );
        })}
      </span>
    </div>
  );
}
