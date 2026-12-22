"use client";
import type { Display } from "@core/schema.ts";
import { Segmented } from "../ui/segmented.tsx";

const OPTIONS = [
  { value: "browser", label: "Browser" },
  { value: "app", label: "App" },
] as const;

/** Shows pages in a browser tab, or on the full screen as an installed app. */
export function DisplaySwitch({ value, onChange, wide }: { value: Display; onChange: (display: Display) => void; wide?: boolean }) {
  return <Segmented label="Show pages in" value={value} options={OPTIONS} onChange={onChange} {...(wide ? { wide } : {})} />;
}
