/** One device frame on a transparent page, for `mockups shoot --chrome`. */
import { notFound } from "next/navigation";
import { displayOf } from "@core/display.ts";
import { SingleFrame } from "@/components/single-frame.tsx";
import { hub } from "@/lib/hub.ts";

export default async function FramePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const { project = "", set = "", page = "", round = "" } = q;
  const ref = { project, set };
  const version = q.version ? Number(q.version) : null;
  const data = await hub().round(ref, page, round, version);
  if (data.kind !== "ready") notFound();
  const variation = data.round.variations.find((v) => v.id === q.variation);
  const state = variation?.states.find((s) => s.id === q.state) ?? variation?.states[0];
  // Any device of the catalogue can be asked for; the round's own definitions win.
  const device = data.round.deviceDefinitions[q.device ?? ""] ?? (await hub().library.open(ref).then((s) => s.loadDevices())).get(q.device ?? "");
  const orientation = q.orientation === "landscape" ? "landscape" : "portrait";
  if (!variation || !state || !device?.orientations[orientation]) notFound();
  return <SingleFrame refs={ref} round={{ page, id: round }} version={version} file={variation.file} query={state.query} device={device} orientation={orientation} theme={q.theme === "dark" ? "dark" : "light"} display={q.display === "app" || q.display === "browser" ? q.display : displayOf(data.round)} />;
}
