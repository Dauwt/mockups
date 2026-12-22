"use client";
import { useSearchParams } from "next/navigation";
import { useCallback } from "react";

type Changes = Record<string, string | null>;

/** The current path with query parameters changed; `null` removes one. */
export function withQuery(changes: Changes): string {
  const q = new URLSearchParams(location.search);
  for (const [k, v] of Object.entries(changes)) {
    if (v === null) q.delete(k);
    else q.set(k, v);
  }
  const text = q.toString();
  return location.pathname + (text ? `?${text}` : "");
}

/** What is on screen lives in the URL, so links are exact. Changing it here doesn't ask the server for anything. */
export function useQuery() {
  const query = useSearchParams();
  const set = useCallback((changes: Changes) => window.history.replaceState(null, "", withQuery(changes)), []);
  return { query, set };
}
