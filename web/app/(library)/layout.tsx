import type { ReactNode } from "react";
import { Logo } from "@/components/logo.tsx";
import { AppShell } from "@/components/sidebar/app-shell.tsx";
import { LibrarySidebar } from "@/components/sidebar/library-sidebar.tsx";
import { hub } from "@/lib/hub.ts";

export default async function LibraryLayout({ children }: { children: ReactNode }) {
  const { projects, awaiting } = await hub().overview();
  return (
    <AppShell title={<Logo />} sidebar={<LibrarySidebar projects={projects} awaiting={awaiting} />}>
      <main className="main">{children}</main>
    </AppShell>
  );
}
