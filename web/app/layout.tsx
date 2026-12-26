import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { CommandPalette } from "@/components/command-palette.tsx";
import { DialogProvider } from "@/components/ui/dialog.tsx";
import { AppProvider } from "@/lib/client.tsx";
import { hub } from "@/lib/hub.ts";
import { InboxProvider } from "@/lib/inbox.tsx";
import { readSettings, SETTINGS_COOKIE } from "@/lib/settings-shared.ts";
import { SettingsProvider } from "@/lib/settings.tsx";
import "./globals.css";

export const metadata: Metadata = { title: { default: "mockups", template: "%s · mockups" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1 };
// Everything shows the library as it is now.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [jar, head, waiting] = await Promise.all([cookies(), headers(), hub().inbox()]);
  const settings = readSettings(jar.get(SETTINGS_COOKIE)?.value);
  const { info } = hub();
  const host = head.get("host") ?? "localhost";
  const config = {
    token: head.get("x-mockups-local") === "1" ? info.token : "",
    hostname: host.replace(/:\d+$/, ""),
    contentPort: info.contentPort,
    contentOrigin: head.get("x-mockups-content"),
    lan: info.lan,
    version: info.version,
    nonce: info.nonce,
  };
  return (
    <html lang="en" data-ui={settings.ui} suppressHydrationWarning>
      <body>
        <SettingsProvider initial={settings}>
          <AppProvider config={config}>
            <InboxProvider initial={waiting}>
              <DialogProvider>
                {children}
                <CommandPalette />
              </DialogProvider>
            </InboxProvider>
          </AppProvider>
        </SettingsProvider>
      </body>
    </html>
  );
}
