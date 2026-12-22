import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { RoundView } from "@/components/round-view.tsx";
import { hub, setView } from "@/lib/hub.ts";
import { markdown } from "@/lib/markdown.ts";
import { refKey } from "@/lib/ref.ts";
import { slotsOf } from "@/components/viewer/slots.ts";
import { readSettings, SETTINGS_COOKIE } from "@/lib/settings-shared.ts";
import { displayOf } from "@core/display.ts";
import type { SetRef } from "@core/library.ts";
import type { Display, ResolvedRound, Theme } from "@core/schema.ts";
import type { Pictures } from "@core/views.ts";
import { mockupUrl, paths } from "@core/urls.ts";

type Props = {
  params: Promise<{ project: string; set: string; page: string; round: string; variation?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const load = async ({ params }: Pick<Props, "params">) => {
  const { project, set, page: pageId, round: roundId, variation } = await params;
  const ref = { project, set };
  const view = await setView(ref);
  const page = view.pages.find((p) => p.id === pageId);
  if (!page || "error" in page || (variation?.length ?? 0) > 1) notFound();
  const round = page.rounds.find((r) => r.id === roundId);
  if (!round) notFound();
  return { ref, view, page, round, variation: variation?.[0] ?? null };
};

/** Pictures of every variation as the rail shows them, in both themes. */
async function thumbsOf(ref: SetRef, round: ResolvedRound, version: number | null, display: Display): Promise<Record<string, Pictures>> {
  if (round.variations.length < 2) return {};
  const app = hub();
  const all = round.variations.map(async (v) => {
    const state = v.states[0]!;
    const slot = slotsOf(round, state, display)[0];
    if (!slot) return [v.id, {}] as const;
    const { device, orientation, area } = slot;
    const { width, height } = area.page;
    const of = (theme: Theme) => ({ ref, page: round.page, round: round.id, version, url: mockupUrl({ origin: app.origin(ref), ref, round, version, file: v.file, query: state.query, device, orientation, display, theme }), viewport: { width, height }, box: { width: 200, height: 120 } });
    return [v.id, await app.picturesOf(state.themes, of)] as const;
  });
  return Object.fromEntries(await Promise.all(all));
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { page, round } = await load(props);
  return { title: `${page.title} · ${round.title}` };
}

export default async function RoundPage(props: Props) {
  const { ref, view, page, round, variation } = await load(props);
  const wanted = (await props.searchParams).version;
  const latest = round.versions.at(-1)?.version ?? null;
  const version = wanted === "draft" ? null : typeof wanted === "string" && /^\d+$/.test(wanted) ? Number(wanted) : latest;
  const [data, { awaiting }] = await Promise.all([hub().round(ref, page.id, round.id, version), hub().overview()]);
  // The next round to review: one of this set first, then the newest elsewhere.
  const others = awaiting.filter((a) => refKey(a.ref) !== refKey(ref) || a.page !== page.id);
  const next = others.find((a) => refKey(a.ref) === refKey(ref)) ?? others[0];
  const listening = hub()
    .waiting(refKey(ref))
    .some((w) => w.page === page.id && w.round === round.id && w.version === version);
  const display = data.kind === "ready" ? displayOf(data.round, readSettings((await cookies()).get(SETTINGS_COOKIE)?.value).display) : null;
  return (
    <RoundView
      key={`${page.id}/${round.id}`}
      refs={ref}
      setName={view.manifest.name}
      defaultTheme={view.manifest.defaultTheme ?? view.manifest.themes[0] ?? "light"}
      page={page}
      roundId={round.id}
      version={version}
      data={data}
      thumbs={data.kind === "ready" && display ? { display, of: await thumbsOf(ref, data.round, version, display) } : null}
      briefHtml={data.kind === "ready" ? markdown(data.round.brief) : ""}
      focus={variation}
      awaiting={view.awaiting.some((a) => a.page === page.id && a.round === round.id && a.version === version)}
      listening={listening}
      next={next ? { href: paths.target(next.ref, next.page, next.round), title: `${next.pageTitle}, ${next.roundTitle}` } : null}
    />
  );
}
