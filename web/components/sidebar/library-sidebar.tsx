"use client";
import { usePathname } from "next/navigation";
import { paths } from "@core/urls.ts";
import type { OpenRound, ProjectView } from "@core/views.ts";
import { useSetting, useUpdateSettings } from "@/lib/settings.tsx";
import { SidebarHint, SidebarLink, SubItems } from "./item.tsx";
import styles from "./library-sidebar.module.css";
import { Icon } from "../ui/icon.tsx";
import { SidebarSection } from "./section.tsx";
import { Sidebar, SidebarGroup, SidebarList } from "./sidebar.tsx";

export function LibrarySidebar({ projects, awaiting }: { projects: ProjectView[]; awaiting: OpenRound[] }) {
  const path = usePathname();
  const place = (to: string) => path === to && ("page" as const);
  return (
    <Sidebar label="Library">
      <SidebarGroup>
        <SidebarLink href={paths.home} icon="home" label="Home" current={place(paths.home)} waiting={awaiting.length} />
      </SidebarGroup>
      <SidebarList label="Projects" icon="folder" current={projects.find((p) => path === paths.project(p.id))?.name} waiting={0}>
        <SidebarSection title="Projects" count={projects.length}>
          {projects.map((p) => (
            <Project key={p.id} project={p} />
          ))}
          {!projects.length && <SidebarHint>No projects yet.</SidebarHint>}
        </SidebarSection>
      </SidebarList>
      <SidebarGroup>
        <SidebarLink href={paths.archive} icon="archive" label="Archive" quiet current={place(paths.archive)} />
        <SidebarLink href={paths.trash} icon="trash" label="Trash" quiet current={place(paths.trash)} />
      </SidebarGroup>
    </Sidebar>
  );
}

function Project({ project }: { project: ProjectView }) {
  const path = usePathname();
  const foldedProjects = useSetting("foldedProjects");
  const set = useUpdateSettings();
  const folded = foldedProjects.includes(project.id);
  const sets = project.sets.filter((s) => !s.meta.archivedAt);
  const waiting = sets.reduce((n, s) => n + s.awaiting, 0);
  return (
    <div className={styles.project}>
      <SidebarLink href={paths.project(project.id)} mark={<i />} label={project.name} current={path === paths.project(project.id) && "page"} waiting={folded ? waiting : 0} />
      <button
        type="button"
        className={styles.fold}
        aria-expanded={!folded}
        aria-label={`Sets of ${project.name}`}
        onClick={() => set({ foldedProjects: folded ? foldedProjects.filter((id) => id !== project.id) : [...foldedProjects, project.id] })}
      >
        <Icon name="chevronRight" size={14} />
      </button>
      {!folded && sets.length > 0 && (
        <SubItems>
          {sets.map((s) => (
            <SidebarLink key={s.ref.set} look="sub" href={paths.set(s.ref)} label={s.name} waiting={s.awaiting} />
          ))}
        </SubItems>
      )}
    </div>
  );
}
