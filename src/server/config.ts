/** App settings and the lock file, both in `<home>/state/`. */
import { readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { exists, readJson, toJson, writeAtomic } from "../core/fsutil.ts";
import type { Library } from "../core/library.ts";
import { PACKAGE_ROOT } from "../core/set.ts";

export const VERSION = (JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")) as { version: string }).version;
export const WEB_DIR = join(PACKAGE_ROOT, "web");

/** Id of the built UI, to notice an update under a running app. */
export function buildId(): string {
  try {
    return readFileSync(join(WEB_DIR, ".next", "BUILD_ID"), "utf8").trim();
  } catch {
    return "none";
  }
}

const settings = z.object({
  /** The app's port; mockup files are served on the next one. */
  port: z.number().int().min(1024).max(65534).default(4700),
  /** Reachable from the local network. */
  lan: z.boolean().default(false),
  /** Desktop notification when a round is presented. */
  notifications: z.boolean().default(true),
});
export type AppSettings = z.infer<typeof settings>;

const settingsPath = (library: Library) => join(library.stateDir, "settings.json");

export async function loadSettings(library: Library): Promise<AppSettings> {
  const path = settingsPath(library);
  if (!(await exists(path))) return settings.parse({});
  return (await readJson(path, settings, "state/settings.json")).value;
}

export async function saveSettings(library: Library, patch: Partial<AppSettings>): Promise<AppSettings> {
  const value = { ...(await loadSettings(library)), ...patch };
  await writeAtomic(settingsPath(library), toJson(value));
  return value;
}

export interface ServerInfo {
  pid: number;
  nonce: string;
  home: string;
  url: string;
  contentPort: number;
  /** The app's address on the local network, when opened with `--lan`. */
  lan: string | null;
  /** Needed for every change; the file is readable only by the user. */
  token: string;
  version: string;
  build: string;
  startedAt: string;
}

const infoPath = (library: Library) => join(library.stateDir, "server.json");

export async function readServerInfo(library: Library): Promise<ServerInfo | null> {
  try {
    return JSON.parse(await readFile(infoPath(library), "utf8")) as ServerInfo;
  } catch {
    return null;
  }
}

export async function writeServerInfo(library: Library, info: ServerInfo): Promise<void> {
  await writeAtomic(infoPath(library), toJson(info), 0o600);
}

/** Removes the lock file only if it still belongs to `nonce`. */
export async function removeServerInfo(library: Library, nonce: string): Promise<void> {
  if ((await readServerInfo(library))?.nonce === nonce) await rm(infoPath(library), { force: true });
}
