import { ActivityFeed } from "@/components/activity-feed.tsx";
import { SetActions } from "@/components/library-actions.tsx";
import { Clamp } from "@/components/library/clamp.tsx";
import { Notice } from "@/components/library/notice.tsx";
import { Page } from "@/components/library/page.tsx";
import { readable } from "@/components/library/page-order.ts";
import { CardRows } from "@/components/library/preview-card.tsx";
import { RoundRow } from "@/components/library/round-row.tsx";
import { SetPages } from "@/components/library/set-pages.tsx";
import { EmptyState, PageHeader, SectionTitle } from "@/components/ui/page-header.tsx";
import { hub, setView } from "@/lib/hub.ts";

export default async function SetPage({ params }: { params: Promise<{ project: string; set: string }> }) {
  const ref = await params;
  const { manifest, meta, pages, activity, awaiting, unhandled } = await setView(ref);
  const ok = await hub().pictured(ref, readable(pages));
  return (
    <main className="main">
      <Page>
        <PageHeader
          title={manifest.name}
          actions={
            <SetActions refs={ref} name={manifest.name} archived={Boolean(meta.archivedAt)} dir={hub().library.setDir(ref)} activity={activity.length > 0 && <ActivityFeed items={activity.slice(0, 40)} />} />
          }
        >
          {manifest.description && <Clamp>{manifest.description}</Clamp>}
        </PageHeader>
        {meta.archivedAt && <Notice>Archived. It stays readable and is hidden from the home page.</Notice>}
        {pages.map(
          (p) =>
            "error" in p && (
              <Notice key={p.id} tone="bad">
                <b>{p.id}</b> can’t be read. {p.error}
              </Notice>
            ),
        )}
        {awaiting.length > 0 && (
          <section>
            <SectionTitle count={awaiting.length}>Waiting for you</SectionTitle>
            <CardRows>
              {awaiting.map((o) => (
                <RoundRow key={o.page} open={o} turn="user" cover={ok.find((p) => p.id === o.page)?.cover} />
              ))}
            </CardRows>
          </section>
        )}
        {ok.length > 0 && <SetPages refs={ref} pages={ok} open={{ awaiting, unhandled }} />}
        {!pages.length && (
          <EmptyState icon="page" title="No pages yet">
            They appear here as the agent adds them.
          </EmptyState>
        )}
      </Page>
    </main>
  );
}
