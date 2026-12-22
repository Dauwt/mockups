import { Compare, type Side } from "@/components/compare.tsx";
import { EmptyState } from "@/components/ui/page-header.tsx";
import styles from "@/components/viewer/main.module.css";
import { TopBar } from "@/components/viewer/top-bar.tsx";
import { hub, setView } from "@/lib/hub.ts";

export const metadata = { title: "Compare" };

type Props = { params: Promise<{ project: string; set: string }>; searchParams: Promise<Record<string, string | undefined>> };

/** Each side is `<page>/<round>/<variation>@<version or draft>`. */
export default async function ComparePage({ params, searchParams }: Props) {
  const ref = await params;
  const query = await searchParams;
  const view = await setView(ref);
  const pages = view.pages.flatMap((p) => ("error" in p || !p.rounds.length ? [] : [p]));

  const side = async (text: string | undefined): Promise<Side | null> => {
    const m = /^([^/@]+)\/([^/@]+)(?:\/([^/@]+))?(?:@(\d+|draft))?$/.exec(text ?? "");
    const page = pages.find((p) => p.id === m?.[1]) ?? pages[0];
    const round = page?.rounds.find((r) => r.id === m?.[2]) ?? page?.rounds.at(-1);
    if (!page || !round) return null;
    const asked = m?.[4];
    const version = asked === "draft" ? null : asked ? Number(asked) : (round.versions.at(-1)?.version ?? null);
    return { page: page.id, round: round.id, version, variation: m?.[3] ?? null, data: await hub().round(ref, page.id, round.id, version) };
  };
  const [a, b] = await Promise.all([side(query.a), side(query.b)]);
  return (
    <main className={styles.main}>
      {a && b ? (
        <Compare refs={ref} setName={view.manifest.name} pages={pages} a={a} b={b} defaultTheme={view.manifest.defaultTheme ?? view.manifest.themes[0] ?? "light"} />
      ) : (
        <>
          <TopBar refs={ref} setName={view.manifest.name} title="Compare" />
          <div className={styles.message}>
            <EmptyState icon="compare" title="Nothing to compare yet">
              Once this set has a round, two of its variations or versions fit here side by side.
            </EmptyState>
          </div>
        </>
      )}
    </main>
  );
}
