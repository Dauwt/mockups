"use client";
/** The inbox, kept current on every page whatever set it shows, and its count in the browser tab. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RpcOutput } from "@server/rpc.ts";
import { INBOX_CHANGED, useRpc } from "./client.tsx";

export type InboxData = RpcOutput<"app.inbox">;
interface Value extends InboxData {
  setNotifications: (on: boolean) => Promise<void>;
}
const Context = createContext<Value | null>(null);

export function useInbox(): Value {
  const value = useContext(Context);
  if (!value) throw new Error("useInbox needs <InboxProvider>");
  return value;
}

export function InboxProvider({ initial, children }: { initial: InboxData; children: ReactNode }) {
  const rpc = useRpc();
  const [data, setData] = useState(initial);
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    const next = await rpc("app.inbox", {}).catch(() => null); // The app may be restarting; the next event asks again.
    if (next && mine === asked.current) setData(next);
  }, [rpc]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 80);
    };
    window.addEventListener(INBOX_CHANGED, soon);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(INBOX_CHANGED, soon);
    };
  }, [load]);
  useTabCount(data.yours.length);

  const setNotifications = useCallback(
    async (on: boolean) => {
      const { notifications } = await rpc("app.settings", { notifications: on });
      setData((d) => ({ ...d, notifications }));
    },
    [rpc],
  );
  const value = useMemo(() => ({ ...data, setNotifications }), [data, setNotifications]);
  return <Context value={value}>{children}</Context>;
}

/** "(2) Web app · mockups". Next.js writes the title of each page, so the count is put back after it does. */
function useTabCount(count: number) {
  useEffect(() => {
    const write = () => {
      const title = document.title.replace(/^\(\d+\) /, "");
      const wanted = count ? `(${count}) ${title}` : title;
      if (document.title !== wanted) document.title = wanted;
    };
    write();
    const observer = new MutationObserver(write);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [count]);
}
