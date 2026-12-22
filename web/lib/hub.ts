/**
 * Server components read the app's state directly from the hub, which runs in
 * the same process (src/server/ui.ts). Only types are imported from the server.
 */
import "server-only";
import { notFound } from "next/navigation";
import type { SetRef } from "@core/library.ts";
import type { SetView } from "@core/views.ts";
import type { Hub } from "@server/hub.ts";

export function hub(): Hub {
  const instance = (globalThis as { __mockupsHub?: Hub }).__mockupsHub;
  if (!instance) throw new Error("The UI must be started by `mockups serve`, not by `next`.");
  return instance;
}

/** Turns "doesn't exist" (exit code 4) into the 404 page. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (err) {
    if ((err as { code?: unknown }).code === 4) notFound();
    throw err;
  }
}

export const setView = (ref: SetRef): Promise<SetView> => orNotFound(hub().view(ref));
