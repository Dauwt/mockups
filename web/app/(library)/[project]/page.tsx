import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ProjectActions } from "@/components/library-actions.tsx";
import { Page } from "@/components/library/page.tsx";
import { CardGrid } from "@/components/library/preview-card.tsx";
import { SetCard } from "@/components/set-card.tsx";
import { EmptyState, PageHeader, SectionTitle } from "@/components/ui/page-header.tsx";
import { hub } from "@/lib/hub.ts";

type Props = { params: Promise<{ project: string }> };

const load = async ({ params }: Props) => {
  const { project: id } = await params;
  const { projects, agents } = await hub().overview();
  return { project: projects.find((p) => p.id === id), agents };
};

export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await load(props)).project?.name ?? "Not found" };
}

export default async function ProjectPage(props: Props) {
  const { project, agents } = await load(props);
  if (!project) notFound();
  const sets = await Promise.all(project.sets.map(async (s) => (await hub().pictured(s.ref, [s]))[0]!));
  const active = sets.filter((s) => !s.meta.archivedAt);
  const archived = sets.filter((s) => s.meta.archivedAt);
  const card = (s: (typeof active)[number]) => <SetCard key={s.ref.set} set={s} agent={agents[`${s.ref.project}/${s.ref.set}`]} />;
  return (
    <Page>
      <PageHeader title={project.name} actions={<ProjectActions id={project.id} name={project.name} />}>
        {project.repos.map((r) => r.replace(/^(?:git|path):/, "")).join(" · ")}
      </PageHeader>
      {active.length ? (
        <CardGrid>{active.map(card)}</CardGrid>
      ) : (
        <EmptyState icon="layers" title="No active mockup sets">
          An agent working in this project starts one with <code>mockups new</code>.
        </EmptyState>
      )}
      {archived.length > 0 && (
        <>
          <SectionTitle count={archived.length}>Archived</SectionTitle>
          <CardGrid>{archived.map(card)}</CardGrid>
        </>
      )}
    </Page>
  );
}
