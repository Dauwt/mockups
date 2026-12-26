"use client";
/** What every client component needs from the app: configuration, operations and live updates. */
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { contentOrigin, paths } from "@core/urls.ts";
import type { SetRef } from "@core/library.ts";
import type { Picture } from "@core/views.ts";
import type { HubEvent } from "@server/hub.ts";
import type { RpcInput, RpcName, RpcOutput } from "@server/rpc.ts";
import { listen } from "./live.ts";
import { ToastProvider, useToast } from "@/components/toast.tsx";
import { arrive } from "@/components/nav-link.tsx";
import { skipTransition } from "@/components/ui/page-transition.tsx";

export interface AppConfig {
  /** Empty for other devices until they open the QR code's link. */
  token: string;
  /** Host name the page was opened with. */
  hostname: string;
  contentPort: number;
  /** Where a proxy serves mockup files, when the page was opened through one. */
  contentOrigin: string | null;
  /** The app's address on the local network, when it's shared there. */
  lan: string | null;
  version: string;
  nonce: string;
}

const Config = createContext<AppConfig | null>(null);
export function useConfig(): AppConfig {
  const value = useContext(Config);
  if (!value) throw new Error("useConfig needs <AppProvider>");
  return value;
}

export function useContentOrigin(ref: SetRef): string {
  const { hostname, contentPort, contentOrigin: outside } = useConfig();
  return outside ?? contentOrigin(hostname, contentPort, ref);
}

// Operations ------------------------------------------------------------------

export class RpcError extends Error {
  readonly status: number;
  readonly details: string[];
  constructor(status: number, message: string, details: string[]) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const TOKEN_KEY = "mockups-token";

/** The token of another device comes from its QR link (`#token=`) and stays for the tab. */
function deviceToken(): string {
  try {
    const hash = new URLSearchParams(location.hash.slice(1));
    const given = hash.get("token");
    if (given) {
      sessionStorage.setItem(TOKEN_KEY, given);
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    return given ?? sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Something the inbox shows may have changed (lib/inbox.tsx). */
export const INBOX_CHANGED = "mockups:inbox";

export type Rpc = <N extends RpcName>(name: N, input: RpcInput<N>) => Promise<RpcOutput<N>>;

export function useRpc(): Rpc {
  const { token } = useConfig();
  return useMemo<Rpc>(
    () => async (name, input) => {
      const res = await fetch(`/api/rpc/${name}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Mockups-Token": token || deviceToken() },
        body: JSON.stringify(input),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; details?: string[] };
      if (!res.ok) throw new RpcError(res.status, body.error ?? res.statusText, body.details ?? []);
      return body as never;
    },
    [token],
  );
}

/** Sends an image for feedback and returns the name it is stored under. */
export function useImageUpload(ref: SetRef) {
  const { token } = useConfig();
  const url = paths.images(ref);
  return useCallback(
    // fetch() can't tell how much was sent.
    (file: File, onProgress: (part: number) => void) =>
      new Promise<string>((resolve, reject) => {
        const req = new XMLHttpRequest();
        req.open("POST", url);
        req.setRequestHeader("Content-Type", "application/octet-stream");
        req.setRequestHeader("X-Mockups-Token", token || deviceToken());
        req.responseType = "json";
        req.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
        req.onload = () => {
          const body = req.response as { name?: string; error?: string } | null;
          if (req.status === 200 && body?.name) resolve(body.name);
          else reject(new RpcError(req.status, body?.error ?? "The app couldn't store it.", []));
        };
        req.onerror = () => reject(new Error("The app didn't answer. Check that it is running and try again."));
        req.send(file);
      }),
    [url, token],
  );
}

// Pictures of mockups -----------------------------------------------------------

/** Ids of pictures that became ready since the page was rendered. */
const made = new Set<string>();
const watching = new Set<() => void>();
const watchMade = (changed: () => void) => {
  watching.add(changed);
  return () => void watching.delete(changed);
};
/** The address of a picture, or null while it doesn't exist. Nothing is loaded again when it arrives. */
export function usePicture(picture: Picture | undefined): string | null {
  const arrived = useSyncExternalStore(watchMade, () => picture !== undefined && made.has(picture.id), () => false);
  return picture && (picture.ready || arrived) ? paths.picture(picture.id) : null;
}

// Live updates ------------------------------------------------------------------

type FilesListener = (key: string, paths: string[]) => void;
const Files = createContext<Set<FilesListener> | null>(null);

/** Calls back when mockup files of a set changed on disk. */
export function useFileChanges(ref: SetRef, listener: (paths: string[]) => void) {
  const listeners = useContext(Files);
  const latest = useRef(listener);
  latest.current = listener;
  const key = `${ref.project}/${ref.set}`;
  useEffect(() => {
    const on: FilesListener = (k, paths) => k === key && latest.current(paths);
    listeners?.add(on);
    return () => void listeners?.delete(on);
  }, [listeners, key]);
}

export function AppProvider({ config, children }: { config: AppConfig; children: ReactNode }) {
  return (
    <Config value={config}>
      <ToastProvider>
        <LiveUpdates nonce={config.nonce}>{children}</LiveUpdates>
      </ToastProvider>
    </Config>
  );
}

/** Not in the middle of a word: the rest of it would go to the shortcuts of the new page. */
function reloadWhenIdle() {
  const field = document.activeElement?.closest("input, textarea, [contenteditable]");
  if (field) field.addEventListener("blur", () => location.reload(), { once: true });
  else location.reload();
}

function LiveUpdates({ nonce, children }: { nonce: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const path = useRef(pathname);
  path.current = pathname;
  const [listeners] = useState(() => new Set<FilesListener>());
  const { toast, dismiss } = useToast();

  useEffect(() => void deviceToken(), []);
  // Arriving at a round answers the notification about it.
  useEffect(() => dismiss(pathname), [dismiss, pathname]);
  useEffect(arrive, [pathname]);
  // Input never waits for an animation.
  useEffect(() => {
    const inputs = ["pointerdown", "keydown", "popstate"];
    for (const name of inputs) window.addEventListener(name, skipTransition, { capture: true, passive: true });
    return () => {
      for (const name of inputs) window.removeEventListener(name, skipTransition, true);
    };
  }, []);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Something changed while nobody was looking. */
    let missed = false;
    const refresh = () => {
      clearTimeout(timer);
      if (document.hidden) missed = true;
      else timer = setTimeout(() => router.refresh(), 60);
    };
    const onShow = () => {
      if (document.hidden || !missed) return;
      missed = false;
      router.refresh();
    };
    document.addEventListener("visibilitychange", onShow);
    // Pages of one set only care about that set.
    const concerns = (key: string) => path.current.split("/").length < 3 || path.current.startsWith("/-/") || `${path.current}/`.startsWith(`/${key}/`);
    const opened = performance.now();
    const stop = listen((data) => {
      const event = JSON.parse(data) as HubEvent | { type: "hello"; nonce: string };
      if (event.type === "pictures") {
        for (const id of event.ids) made.add(id);
        for (const changed of watching) changed();
        return;
      }
      // The inbox is about every set, so it hears of everything.
      window.dispatchEvent(new Event(INBOX_CHANGED));
      if (event.type === "hello") {
        if (event.nonce !== nonce) reloadWhenIdle(); // The app restarted, maybe as a new version.
        else if (performance.now() - opened > 2000) refresh(); // Connected again, or by another tab: something may have been missed.
      } else if (event.type === "library") refresh();
      else if (event.type === "presented") {
        const url = new URL(event.url).pathname;
        if (url !== path.current) toast({ id: url, title: "Ready for your review", body: event.title, tone: "attention", action: { label: "Review", href: url }, duration: 15_000 });
        // The version on screen stays, because the user may be answering it.
        else if (new URLSearchParams(location.search).has("version")) toast({ id: url, title: "A new version is ready", body: event.title, tone: "attention", action: { label: "Show it", href: url }, duration: 60_000 });
      } else {
        if (event.type === "set") for (const l of listeners) l(event.key, event.paths);
        if ((event.type === "agents" || event.data) && concerns(event.key)) refresh();
      }
    });
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onShow);
      stop();
    };
  }, [router, listeners, nonce, toast]);

  return <Files value={listeners}>{children}</Files>;
}
