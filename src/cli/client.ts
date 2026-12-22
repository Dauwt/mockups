/** Calls the app, starting it when needed, and works out which set a command is about. */
import { MockupsError, usageError, type ExitCode } from "../core/errors.ts";
import { Library, type SetRef } from "../core/library.ts";
import { detectWorkspace, type Workspace } from "../core/repo.ts";
import { ID_PATTERN } from "../core/schema.ts";
import { buildId, type ServerInfo } from "../server/config.ts";
import type { RpcInput, RpcName, RpcOutput } from "../server/rpc.ts";
import { log, str, type Values } from "./args.ts";
import { findRunning, start } from "./lifecycle.ts";

export const library = new Library();

let workspacePromise: Promise<Workspace> | null = null;
export const workspace = () => (workspacePromise ??= detectWorkspace(process.cwd()));

let app: ServerInfo | null = null;
export async function ensureApp(): Promise<ServerInfo> {
  if (app) return app;
  const { info, started } = await start(library);
  if (started) log(`Started mockups at ${info.url}`);
  else if (info.build !== buildId()) log("mockups was updated since the app started; run `mockups restart` to use the new version.");
  return (app = info);
}

/** The app is unreachable, as opposed to an operation failing. */
export class Unreachable extends MockupsError {}

export async function callOn<N extends RpcName>(info: ServerInfo, name: N, input: RpcInput<N>): Promise<RpcOutput<N>> {
  const { root, branch } = await workspace();
  let res: Response;
  let body: unknown;
  try {
    res = await fetch(`${info.url}/api/rpc/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Mockups-Token": info.token, "X-Mockups-Agent": encodeURIComponent(JSON.stringify({ root, branch })) },
      body: JSON.stringify(input),
    });
    body = await res.json();
  } catch (err) {
    throw new Unreachable(1, "The app stopped answering", [(err as Error).message]);
  }
  if (!res.ok) {
    const e = body as { error?: string; details?: string[]; code?: ExitCode };
    throw new MockupsError(e.code || 1, e.error ?? res.statusText, e.details ?? []);
  }
  return body as RpcOutput<N>;
}

export const call = async <N extends RpcName>(name: N, input: RpcInput<N>): Promise<RpcOutput<N>> => callOn(await ensureApp(), name, input);

/** For `wait`: keeps asking through restarts, without starting an app the user stopped. */
export async function callPatiently<N extends RpcName>(name: N, input: RpcInput<N>, deadline: number): Promise<RpcOutput<N>> {
  for (let told = false; ; ) {
    const info = await findRunning(library);
    if (info) {
      app = info;
      try {
        return await callOn(info, name, input);
      } catch (err) {
        if (!(err instanceof Unreachable)) throw err;
      }
    }
    if (Date.now() > deadline) throw new MockupsError(3, "The app isn't running");
    if (!told) log("The app isn't running; waiting for it to come back…");
    told = true;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export interface OpenSet {
  ref: SetRef;
  name: string;
  dir: string;
  url: string;
}

/** `--set`, `MOCKUPS_SET`, the worktree's binding, or the project's only set. */
export async function currentSet(values: Values): Promise<OpenSet> {
  const set = str(values, "set") ?? process.env.MOCKUPS_SET;
  return call("library.resolve", { workspace: await workspace(), ...(set ? { set } : {}) });
}

export interface Target {
  page: string;
  round?: string;
  variation?: string;
}

/** Parses "page", "page/round" or "page/round/variation". */
export function parseTarget(value: string | undefined): Target {
  if (!value) throw usageError("A target is required: <page>, <page>/<round> or <page>/<round>/<variation>");
  const parts = value.split("/").filter(Boolean);
  if (!parts.length || parts.length > 3 || !parts.every((p) => ID_PATTERN.test(p))) {
    throw usageError(`Invalid target "${value}"`, ["Use lowercase kebab-case ids: page, page/round or page/round/variation."]);
  }
  const [page, round, variation] = parts as [string, string?, string?];
  return { page, ...(round ? { round } : {}), ...(variation ? { variation } : {}) };
}

export function parsePage(value: string | undefined): string {
  const t = parseTarget(value);
  if (t.round) throw usageError(`Expected a page, got "${value}"`);
  return t.page;
}

export function parseRound(value: string | undefined): { page: string; round: string } {
  const t = parseTarget(value);
  if (!t.round || t.variation) throw usageError(`Expected <page>/<round>, got "${value}"`);
  return { page: t.page, round: t.round };
}

export function parseVariation(value: string | undefined): { page: string; round: string; variation: string } {
  const t = parseTarget(value);
  if (!t.round || !t.variation) throw usageError(`Expected <page>/<round>/<variation>, got "${value}"`);
  return { page: t.page, round: t.round, variation: t.variation };
}
