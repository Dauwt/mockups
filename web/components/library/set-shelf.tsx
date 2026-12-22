import { paths } from "@core/urls.ts";
import type { SetView } from "@core/views.ts";
import { NavLink } from "../nav-link.tsx";
import { ButtonLink } from "../ui/button.tsx";
import { LiveDot } from "../ui/status.tsx";
import { PageCard } from "./page-card.tsx";
import { byUrgency, isDone, lastAt, readable, turnOf } from "./page-order.ts";
import { Progress } from "./progress.tsx";
import styles from "./set-shelf.module.css";

/** A set in progress with the pages worth opening next. */
export function SetShelf({ view, project, working }: { view: SetView; project: string; working: boolean }) {
  const pages = readable(view.pages);
  const recent = pages.toSorted((a, b) => (lastAt(a) < lastAt(b) ? 1 : lastAt(a) > lastAt(b) ? -1 : 0));
  return (
    <section className={styles.shelf}>
      <div className={styles.head}>
        <NavLink className={styles.name} data-glide href={paths.set(view.ref)}>
          {view.manifest.name}
          <small>{project}</small>
        </NavLink>
        {working && (
          <span className={styles.agent} data-glide>
            <LiveDot who="agent" /> Agent working
          </span>
        )}
        <Progress approved={pages.filter(isDone).length} converging={pages.filter((p) => p.status === "converging").length} total={view.pages.length} />
        <ButtonLink className={styles.all} data-glide variant="ghost" href={paths.set(view.ref)}>
          {view.pages.length === 1 ? "Open set" : `All ${view.pages.length} pages`}
        </ButtonLink>
      </div>
      <div className={styles.strip}>
        {byUrgency(recent, view)
          .slice(0, 4)
          .map((p) => (
            <PageCard key={p.id} refs={view.ref} page={p} turn={turnOf(p.id, view)} />
          ))}
      </div>
    </section>
  );
}
