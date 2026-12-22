"use client";
/** The pages of a set by phase, with a filter once they differ in status. */
import type { SetRef } from "@core/library.ts";
import type { PageOk } from "@core/views.ts";
import { useQuery } from "@/lib/use-query.ts";
import { SectionTitle } from "../ui/page-header.tsx";
import { Segmented } from "../ui/segmented.tsx";
import { PageCard } from "./page-card.tsx";
import { byUrgency, isDone, turnOf, type Open } from "./page-order.ts";
import { CardGrid } from "./preview-card.tsx";
import { Progress } from "./progress.tsx";
import styles from "./set-pages.module.css";

const PHASES = [
  ["language", "Design language"],
  ["pages", "Pages"],
] as const;
const FILTERS = [
  ["exploring", "Exploring", (p: PageOk) => p.status === "exploring"],
  ["converging", "Converging", (p: PageOk) => p.status === "converging"],
  ["approved", "Approved", isDone],
] as const;

export function SetPages({ refs, pages, open }: { refs: SetRef; pages: PageOk[]; open: Open }) {
  const { query, set } = useQuery();
  const filters = FILTERS.map(([value, label, test]) => ({ value: value as string, label: `${label} ${pages.filter(test).length}`, test })).filter((f) => pages.some(f.test));
  const current = filters.length > 1 ? filters.find((f) => f.value === query.get("status")) : undefined;
  const shown = byUrgency(current ? pages.filter(current.test) : pages, open);
  return (
    <>
      <div className={styles.bar}>
        <Progress approved={pages.filter(isDone).length} converging={pages.filter((p) => p.status === "converging").length} total={pages.length} />
        {filters.length > 1 && (
          <Segmented label="Show pages" value={current?.value ?? "all"} options={[{ value: "all", label: `All ${pages.length}` }, ...filters]} onChange={(v) => set({ status: v === "all" ? null : v })} />
        )}
      </div>
      {PHASES.map(([phase, title]) => {
        const list = shown.filter((p) => p.phase === phase);
        if (!list.length) return null;
        return (
          <section key={phase}>
            <SectionTitle count={list.length}>{title}</SectionTitle>
            <CardGrid>
              {list.map((p) => (
                <PageCard key={p.id} refs={refs} page={p} turn={turnOf(p.id, open)} />
              ))}
            </CardGrid>
          </section>
        );
      })}
    </>
  );
}
