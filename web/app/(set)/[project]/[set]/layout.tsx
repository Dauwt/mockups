import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppShell } from "@/components/sidebar/app-shell.tsx";
import { SetSidebar } from "@/components/sidebar/set-sidebar.tsx";
import { hub, setView } from "@/lib/hub.ts";

type Props = { params: Promise<{ project: string; set: string }>; children: ReactNode };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { manifest } = await setView(await params);
  return { title: { default: manifest.name, template: `%s · ${manifest.name}` } };
}

export default async function SetLayout({ params, children }: Props) {
  const ref = await params;
  const [view, { projects }] = await Promise.all([setView(ref), hub().overview()]);
  const project = projects.find((p) => p.id === ref.project) ?? { name: ref.project, sets: [] };
  const { name } = view.manifest;
  return (
    <AppShell title={name} sidebar={<SetSidebar refs={ref} name={name} project={project} pages={view.pages} awaiting={view.awaiting} />}>
      {children}
    </AppShell>
  );
}
