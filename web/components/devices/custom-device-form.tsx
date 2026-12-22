"use client";
/** Describes a device that isn't in the catalogue, with a drawing of it that follows the form. */
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { checkCustomDevice, customDevice, type CustomDevice, type CustomField } from "@core/custom-device.ts";
import { DEFAULT_DISPLAY, frameSize, pageArea } from "@core/display.ts";
import type { Device } from "@core/schema.ts";
import { Button, IconButton } from "../ui/button.tsx";
import { Segmented } from "../ui/segmented.tsx";
import styles from "./device-picker.module.css";
import { DeviceDrawing } from "./device-drawing.tsx";
import type { Catalogue } from "./shown.ts";

const KINDS = [
  { value: "phone", label: "Phone" },
  { value: "tablet", label: "Tablet" },
  { value: "laptop", label: "Laptop" },
  { value: "desktop", label: "Desktop" },
] as const;
type Numbers = "width" | "height" | "dpr" | "screenRadius";
/** A sensible start for each kind, used until the numbers are edited. */
const START: Record<Device["kind"], Record<Numbers, string>> = {
  phone: { width: "390", height: "844", dpr: "3", screenRadius: "40" },
  tablet: { width: "800", height: "1280", dpr: "2", screenRadius: "20" },
  laptop: { width: "1366", height: "768", dpr: "1", screenRadius: "0" },
  desktop: { width: "1680", height: "1050", dpr: "1", screenRadius: "0" },
};
const PREVIEW = { width: 300, height: 114 };

export function CustomDeviceForm({ catalogue, onAdd, onClose }: { catalogue: Catalogue; onAdd: (device: Device) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Device["kind"]>("phone");
  const [numbers, setNumbers] = useState(START.phone);
  const [edited, setEdited] = useState(false);
  const [browser, setBrowser] = useState(true);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const number = (text: string) => (text.trim() ? Number(text.replace(",", ".")) : NaN);
  const input: CustomDevice = { name, kind, browser, width: number(numbers.width), height: number(numbers.height), dpr: number(numbers.dpr), screenRadius: number(numbers.screenRadius) };
  const problems = checkCustomDevice(input, (id) => Object.hasOwn(catalogue, id));
  const { name: _name, ...sizes } = problems;
  const device = Object.keys(sizes).length ? null : customDevice(input);
  // The name is only missed once the form is sent; a wrong number or a taken name shows at once.
  const message = (field: CustomField) => (field === "name" && !name.trim() && !tried ? undefined : problems[field]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.keys(problems).length) return;
    setBusy(true);
    setFailed(null);
    try {
      await onAdd(customDevice(input));
      onClose();
    } catch (err) {
      setFailed([(err as Error).message, ...((err as { details?: string[] }).details ?? [])].join(" "));
      setBusy(false);
    }
  };
  const field = (key: Numbers, label: string, unit?: string) => (
    <Field label={label} problem={message(key)}>
      {(props) => (
        <span className={styles.input}>
          <input
            {...props}
            inputMode="decimal"
            value={numbers[key]}
            onChange={(e) => {
              setEdited(true);
              setNumbers({ ...numbers, [key]: e.target.value });
            }}
          />
          {unit && <i>{unit}</i>}
        </span>
      )}
    </Field>
  );

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <div className={styles.formTop}>
        <IconButton icon="arrowLeft" label="Back to devices" onClick={onClose} />
        <b>Custom device</b>
      </div>
      <Preview device={device} />
      <div className={styles.fields}>
        <Field label="Name" problem={message("name")} wide>
          {(props) => (
            <span className={styles.input}>
              <input {...props} autoFocus value={name} placeholder="Reception kiosk" onChange={(e) => setName(e.target.value)} />
            </span>
          )}
        </Field>
        <div className={styles.wide}>
          <Segmented
            wide
            label="Kind"
            value={kind}
            options={KINDS}
            onChange={(next) => {
              setKind(next);
              if (!edited) setNumbers(START[next]);
            }}
          />
        </div>
        {field("width", "Screen width", "px")}
        {field("height", "Screen height", "px")}
        {field("dpr", "Pixel ratio")}
        {field("screenRadius", "Corner radius", "px")}
        <label className={styles.check}>
          <input type="checkbox" checked={browser} onChange={(e) => setBrowser(e.target.checked)} />
          <span>
            Browser bars
            <small>Off: pages always fill the screen, as on a kiosk.</small>
          </span>
        </label>
      </div>
      <div className={styles.foot}>
        <span className={styles.spacer} />
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          Add to this set
        </Button>
        {failed && (
          <p role="alert" className={styles.problem}>
            {failed}
          </p>
        )}
      </div>
    </form>
  );
}

function Preview({ device }: { device: Device | null }) {
  if (!device) return <div className={styles.preview}>Fix the numbers to see it</div>;
  const orientation = device.orientations.portrait ? "portrait" : "landscape";
  const { width, height } = frameSize(device, orientation, true, DEFAULT_DISPLAY);
  const { page } = pageArea(device, orientation, DEFAULT_DISPLAY)!;
  return (
    <div className={styles.preview}>
      <DeviceDrawing device={device} orientation={orientation} display={DEFAULT_DISPLAY} scale={Math.min(PREVIEW.width / width, PREVIEW.height / height)} />
      <span>
        Pages get{" "}
        <b>
          {page.width} × {page.height}
        </b>
      </span>
    </div>
  );
}


function Field({ label, problem, wide, children }: { label: string; problem?: string | undefined; wide?: boolean; children: (props: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined }) => ReactNode }) {
  const id = useId();
  return (
    <div className={wide ? styles.wide : undefined}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-invalid": Boolean(problem), "aria-describedby": problem ? `${id}-problem` : undefined })}
      {problem && (
        <p id={`${id}-problem`} className={styles.problem}>
          {problem}
        </p>
      )}
    </div>
  );
}
