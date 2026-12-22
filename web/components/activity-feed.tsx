import { paths } from "@core/urls.ts";
import type { ActivityItem } from "@core/views.ts";
import styles from "./activity-feed.module.css";
import { NavLink } from "./nav-link.tsx";

const VERB: Record<ActivityItem["kind"], string> = { presented: "presented", answered: "reviewed", approved: "approved", decided: "noted decisions on" };
const NAMES = 6;

function groupBy<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.values()];
}

const dayKey = (at: string) => new Date(at).toDateString();
function dayName(at: string): string {
  const day = new Date(at);
  const today = new Date();
  if (day.toDateString() === today.toDateString()) return "Today";
  if (day.toDateString() === new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).toDateString()) return "Yesterday";
  return day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(day.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
}

/** What happened, newest first: one line per day, set and kind of action, naming the pages it was about. */
export function ActivityFeed({ items, showSet = false }: { items: ActivityItem[]; showSet?: boolean }) {
  if (!items.length) return <p className="muted">Nothing presented yet.</p>;
  return (
    <div className={styles.feed} data-glide>
      {groupBy(items, (a) => dayKey(a.at)).map((day) => (
        <section key={day[0]!.at} className={styles.day}>
          <h3 suppressHydrationWarning>{dayName(day[0]!.at)}</h3>
          <div className={styles.sets}>
            {groupBy(day, (a) => `${a.ref.project}/${a.ref.set}`).map((set) => (
              <div key={set[0]!.setName}>
                {showSet && (
                  <NavLink className={styles.name} href={paths.set(set[0]!.ref)}>
                    {set[0]!.setName}
                  </NavLink>
                )}
                {groupBy(set, (a) => `${a.who} ${a.kind}`).map((list) => (
                  <Line key={`${list[0]!.who} ${list[0]!.kind}`} items={list} />
                ))}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Line({ items }: { items: ActivityItem[] }) {
  const { who, kind } = items[0]!;
  const pages = groupBy(items, (a) => a.page).map((list) => list[0]!);
  return (
    <p className={styles.line}>
      <b>{who === "user" ? "You" : "Agent"}</b> {VERB[kind]}{" "}
      {pages.slice(0, NAMES).map((a, i) => (
        <span key={a.page}>
          {i > 0 && ", "}
          <NavLink href={paths.target(a.ref, a.page, a.round)} title={a.text}>
            {a.pageTitle}
          </NavLink>
        </span>
      ))}
      {pages.length > NAMES && ` and ${pages.length - NAMES} more`}
    </p>
  );
}
