"use client";
import { usePathname } from "next/navigation";
import type { SetRef } from "@core/library.ts";
import { paths } from "@core/urls.ts";
import type { OpenRound, PageOk, PageView, ProjectView } from "@core/views.ts";
import { useNavigate } from "../nav-link.tsx";
import { Icon } from "../ui/icon.tsx";
import { Menu, MenuItem, MenuLabel, MenuLine } from "../ui/menu.tsx";
import { LiveDot } from "../ui/status.tsx";
import { SidebarButton, SidebarHint, SidebarLink } from "./item.tsx";
import { isWithin, PageSection } from "./page-section.tsx";
import { Sidebar, SidebarGroup, SidebarList } from "./sidebar.tsx";

const PHASES = [
  ["language", "Design language"],
  ["pages", "Pages"],
] as const;

export function SetSidebar({ refs, name, project, pages, awaiting }: { refs: SetRef; name: string; project: Pick<ProjectView, "name" | "sets">; pages: PageView[]; awaiting: OpenRound[] }) {
  const path = usePathname();
  const ok = pages.filter((p): p is PageOk => !("error" in p));
  const broken = pages.filter((p) => "error" in p);
  const current = ok.find((p) => isWithin(path, paths.target(refs, p.id)));
  const place = (to: string) => isWithin(path, to) && ("page" as const);
  return (
    <Sidebar label={name}>
      <SidebarGroup>
        <SidebarLink href={paths.home} icon="arrowLeft" label="All projects" quiet />
        <SetMenu refs={refs} name={name} project={project} />
      </SidebarGroup>
      <SidebarGroup>
        <SidebarLink href={paths.set(refs)} icon="grid" label="Overview" current={path === paths.set(refs) && "page"} />
        <SidebarLink href={paths.spec(refs)} icon="book" label="Spec" current={place(paths.spec(refs))} />
        <SidebarLink href={paths.decisions(refs)} icon="history" label="Decisions" current={place(paths.decisions(refs))} />
        <SidebarLink href={paths.compare(refs)} icon="compare" label="Compare" current={place(paths.compare(refs))} />
      </SidebarGroup>
      <SidebarList label="Pages" icon="layers" current={current?.title} waiting={awaiting.length}>
        {PHASES.map(([phase, title]) => {
          const list = ok.filter((p) => p.phase === phase);
          return list.length > 0 && <PageSection key={phase} refs={refs} title={title} pages={list} awaiting={awaiting} />;
        })}
        {broken.length > 0 && (
          <div>
            {broken.map((p) => (
              <SidebarLink key={p.id} href={paths.set(refs)} mark={<Icon name="warning" style={{ color: "var(--bad)" }} />} label={p.id} tip={p.error} />
            ))}
          </div>
        )}
        {!pages.length && <SidebarHint>No pages yet.</SidebarHint>}
      </SidebarList>
    </Sidebar>
  );
}

/** Names the set and switches to another one of the project. */
function SetMenu({ refs, name, project }: { refs: SetRef; name: string; project: Pick<ProjectView, "name" | "sets"> }) {
  const navigate = useNavigate();
  const sets = project.sets.filter((s) => !s.meta.archivedAt || s.ref.set === refs.set);
  return (
    <Menu
      label="Switch set"
      trigger={(props) => <SidebarButton {...props} look="context" icon="folder" label={name} detail={project.name} end={<Icon name="chevronsUpDown" size={14} style={{ color: "var(--muted)" }} />} />}
    >
      <MenuLabel>{project.name}</MenuLabel>
      {sets.map((s) => (
        <MenuItem key={s.ref.set} checked={s.ref.set === refs.set} hint={s.awaiting > 0 && <LiveDot still label="Waiting for your feedback" />} onSelect={() => navigate(paths.set(s.ref))}>
          {s.name}
        </MenuItem>
      ))}
      <MenuLine />
      <MenuItem icon="folder" onSelect={() => navigate(paths.project(refs.project))}>
        Open the project
      </MenuItem>
    </Menu>
  );
}
