import { ActivityFeed } from "@/components/activity-feed.tsx";
import { Page } from "@/components/library/page.tsx";
import { readable } from "@/components/library/page-order.ts";
import { CardGrid, CardRows } from "@/components/library/preview-card.tsx";
import { RoundRow } from "@/components/library/round-row.tsx";
import { SetShelf } from "@/components/library/set-shelf.tsx";
import { SetCard } from "@/components/set-card.tsx";
import { EmptyState, PageHeader, SectionTitle } from "@/components/ui/page-header.tsx";
import { hub } from "@/lib/hub.ts";
import { refKey } from "@/lib/ref.ts";
import type { OpenRound } from "@core/views.ts";

/** Sets in progress that get a line of their pages; older ones are cards. */
const SHELVES = 3;

export default async function Home() {
  const { projects, awaiting, unhandled, activity, agents } = await hub().overview();
  const sets = projects.flatMap((p) => p.sets.map((s) => ({ ...s, project: p.name }))).filter((s) => !s.meta.archivedAt);
  sets.sort((a, b) => (a.lastActivity < b.lastActivity ? 1 : -1));
  if (!sets.length)
    return (
      <Page>
        <EmptyState icon="layers" title="No mockups yet">
          Ask an agent to design something with mockups, and it appears here as it works. Bring in existing mockups with <code>mockups import &lt;folder&gt;</code>.
        </EmptyState>
      </Page>
    );

  const open = new Set([...awaiting, ...unhandled].map((o) => refKey(o.ref)));
  const active = sets.filter((s) => open.has(refKey(s.ref)) || agents[refKey(s.ref)] || s.error || s.pages === 0 || s.approved < s.pages);
  const finished = sets.filter((s) => !active.includes(s));
  // With pictures only for what is on this page.
  const views = new Map(
    await Promise.all(
      active
        .filter((s) => !s.error)
        .map(async (s) => {
          const view = await hub().view(s.ref);
          return [refKey(s.ref), { ...view, pages: await hub().pictured(s.ref, view.pages) }] as const;
        }),
    ),
  );
  const shelves = active.filter((s) => s.cover).slice(0, SHELVES);
  const [rest, done] = await Promise.all([active.filter((s) => !shelves.includes(s)), finished].map((list) => Promise.all(list.map(async (s) => (await hub().pictured(s.ref, [s]))[0]!))));
  const row = (turn: "user" | "agent") => (o: OpenRound) => (
    <RoundRow key={`${refKey(o.ref)}/${o.page}`} open={o} turn={turn} showSet cover={readable(views.get(refKey(o.ref))?.pages ?? []).find((p) => p.id === o.page)?.cover} />
  );
  const card = (s: (typeof sets)[number]) => <SetCard key={refKey(s.ref)} set={s} project={s.project} agent={agents[refKey(s.ref)]} />;

  return (
    <Page>
      <PageHeader title={awaiting.length ? `${awaiting.length} waiting for you` : "All caught up"}>{!awaiting.length && "Nothing needs your review. New rounds appear here when an agent presents them."}</PageHeader>
      {awaiting.length > 0 && <CardRows>{awaiting.map(row("user"))}</CardRows>}
      {unhandled.length > 0 && (
        <>
          <SectionTitle count={unhandled.length}>With the agents</SectionTitle>
          <CardRows>{unhandled.map(row("agent"))}</CardRows>
        </>
      )}
      {active.length > 0 && (
        <>
          <SectionTitle count={active.length}>In progress</SectionTitle>
          {shelves.map((s) => (
            <SetShelf key={refKey(s.ref)} view={views.get(refKey(s.ref))!} project={s.project} working={Boolean(agents[refKey(s.ref)])} />
          ))}
          {rest!.length > 0 && <CardGrid>{rest!.map(card)}</CardGrid>}
        </>
      )}
      {finished.length > 0 && (
        <>
          <SectionTitle count={finished.length}>Finished</SectionTitle>
          <CardGrid>{done!.map(card)}</CardGrid>
        </>
      )}
      {activity.length > 0 && (
        <>
          <SectionTitle>Recent activity</SectionTitle>
          <ActivityFeed items={activity} showSet />
        </>
      )}
    </Page>
  );
}
