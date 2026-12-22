import { notFound, redirect } from "next/navigation";
import { Notice } from "@/components/library/notice.tsx";
import { Page } from "@/components/library/page.tsx";
import { EmptyState, PageHeader } from "@/components/ui/page-header.tsx";
import { setView } from "@/lib/hub.ts";
import { pageHref } from "@/lib/links.ts";

export default async function PageIndex({ params, searchParams }: { params: Promise<{ project: string; set: string; page: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { page: id, ...ref } = await params;
  const page = (await setView(ref)).pages.find((p) => p.id === id);
  if (!page) notFound();
  if (!("error" in page) && page.rounds.length) {
    const query = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => [v ?? []].flat().map((one) => [k, one]))).toString();
    redirect(pageHref(ref, page) + (query && `?${query}`));
  }
  return (
    <main className="main">
      <Page>
        {"error" in page ? (
          <Notice tone="bad">
            <b>{page.id}</b> can’t be read. {page.error}
          </Notice>
        ) : (
          <>
            <PageHeader title={page.title}>{page.summary}</PageHeader>
            <EmptyState icon="page" title="No rounds yet">
              The first one appears here when the agent starts it.
            </EmptyState>
          </>
        )}
      </Page>
    </main>
  );
}
