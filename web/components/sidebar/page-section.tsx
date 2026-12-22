"use client";
/** The pages of one phase, with the rounds of the open one. Long lists get a filter. */
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import type { SetRef } from "@core/library.ts";
import { roundNames } from "@core/round-names.ts";
import { paths } from "@core/urls.ts";
import type { OpenRound, PageOk } from "@core/views.ts";
import { pageHref } from "@/lib/links.ts";
import { plain } from "@/lib/search.ts";
import { useNavigate } from "../nav-link.tsx";
import { IconButton } from "../ui/button.tsx";
import { StatusMark } from "../ui/status.tsx";
import { SidebarHint, SidebarLink, SubItems } from "./item.tsx";
import styles from "./page-section.module.css";
import { SidebarSection } from "./section.tsx";

/** From this many pages on, the list can be filtered. */
const MANY = 10;
export const isWithin = (path: string, to: string) => path === to || path.startsWith(`${to}/`);

export function PageSection({ refs, title, pages, awaiting }: { refs: SetRef; title: string; pages: PageOk[]; awaiting: OpenRound[] }) {
  const navigate = useNavigate();
  /** `null` while the filter is closed. */
  const [filter, setFilter] = useState<string | null>(null);
  const button = useRef<HTMLSpanElement>(null);
  const shown = filter ? pages.filter((p) => plain(p.title).includes(plain(filter.trim()))) : pages;
  const close = () => {
    setFilter(null);
    requestAnimationFrame(() => button.current?.querySelector("button")?.focus());
  };
  const field = filter !== null && (
    <input
      className={styles.filter}
      autoFocus
      value={filter}
      placeholder={`Filter ${title.toLowerCase()}`}
      aria-label={`Filter ${title.toLowerCase()}`}
      onChange={(e) => setFilter(e.target.value)}
      onBlur={() => !filter && setFilter(null)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        } else if (e.key === "Enter" && filter && shown[0]) navigate(pageHref(refs, shown[0]));
      }}
    />
  );
  return (
    <SidebarSection
      title={field || title}
      {...(field ? {} : { count: pages.length })}
      action={
        pages.length >= MANY && (
          <span ref={button}>
            {field ? (
              <IconButton icon="close" label="Clear the filter" onMouseDown={(e) => e.preventDefault()} onClick={close} />
            ) : (
              <IconButton icon="filter" label="Filter" onClick={() => setFilter("")} />
            )}
          </span>
        )
      }
    >
      {shown.map((p) => (
        <PageItem key={p.id} refs={refs} page={p} waiting={awaiting.find((a) => a.page === p.id)} />
      ))}
      {!shown.length && <SidebarHint>Nothing matches.</SidebarHint>}
    </SidebarSection>
  );
}

function PageItem({ refs, page, waiting }: { refs: SetRef; page: PageOk; waiting: OpenRound | undefined }) {
  const path = usePathname();
  const open = isWithin(path, paths.target(refs, page.id));
  const names = open ? roundNames(page) : [];
  return (
    <div>
      <SidebarLink href={pageHref(refs, page)} mark={<StatusMark status={page.status} />} label={page.title} current={open && "within"} waiting={waiting ? 1 : 0} />
      {open && page.rounds.length > 0 && (
        <SubItems>
          {page.rounds.map((r, i) => {
            const to = paths.target(refs, page.id, r.id);
            return <SidebarLink key={r.id} look="sub" href={to} label={names[i]!} current={isWithin(path, to) && "page"} waiting={waiting?.round === r.id ? 1 : 0} />;
          })}
        </SubItems>
      )}
    </div>
  );
}
