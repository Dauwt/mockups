import { Ago } from "@/components/ago.tsx";
import { TrashActions } from "@/components/library-actions.tsx";
import { Page } from "@/components/library/page.tsx";
import { EmptyState, PageHeader } from "@/components/ui/page-header.tsx";
import { hub } from "@/lib/hub.ts";
import styles from "./trash.module.css";

export const metadata = { title: "Trash" };

export default async function TrashPage() {
  const entries = await hub().library.trash();
  return (
    <Page>
      <PageHeader title="Trash">{entries.length > 0 && "Deleted sets stay here until you delete them for good."}</PageHeader>
      {!entries.length && (
        <EmptyState icon="trash" title="The trash is empty">
          Deleted sets stay here until you delete them for good.
        </EmptyState>
      )}
      <ul className={styles.list}>
        {entries.map((e) => (
          <li key={e.id}>
            <span>
              <b>{e.name}</b>
              <small>
                {e.projectName} · deleted <Ago at={e.deletedAt} />
              </small>
            </span>
            <TrashActions id={e.id} name={e.name} />
          </li>
        ))}
      </ul>
    </Page>
  );
}
