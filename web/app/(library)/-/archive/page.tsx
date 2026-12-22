import { Page } from "@/components/library/page.tsx";
import { CardGrid } from "@/components/library/preview-card.tsx";
import { SetCard } from "@/components/set-card.tsx";
import { EmptyState, PageHeader } from "@/components/ui/page-header.tsx";
import { hub } from "@/lib/hub.ts";
import { refKey } from "@/lib/ref.ts";

export const metadata = { title: "Archive" };

export default async function ArchivePage() {
  const { projects } = await hub().overview();
  const archived = projects.flatMap((p) => p.sets.map((s) => ({ ...s, project: p.name }))).filter((s) => s.meta.archivedAt);
  const sets = await Promise.all(archived.map(async (s) => (await hub().pictured(s.ref, [s]))[0]!));
  return (
    <Page>
      <PageHeader title="Archive">{sets.length > 0 && "Sets put away. They stay readable and are hidden from the home page."}</PageHeader>
      {sets.length ? (
        <CardGrid>
          {sets.map((s) => (
            <SetCard key={refKey(s.ref)} set={s} project={s.project} />
          ))}
        </CardGrid>
      ) : (
        <EmptyState icon="archive" title="Nothing archived">
          Archive a set from its page when you are done with it. It stays readable here and leaves the home page.
        </EmptyState>
      )}
    </Page>
  );
}
