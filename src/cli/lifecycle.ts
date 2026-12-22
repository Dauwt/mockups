/** Starting, finding and stopping the one app on this computer. */
import { execFile, spawn } from "node:child_process";
import { existsSync, openSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { MockupsError, usageError } from "../core/errors.ts";
import { isAlive } from "../core/fsutil.ts";
import { defaultHome, type Library } from "../core/library.ts";
import { PACKAGE_ROOT } from "../core/set.ts";
import { readServerInfo, removeServerInfo, type ServerInfo } from "../server/config.ts";

const run = promisify(execFile);
const SELF = fileURLToPath(import.meta.url);
const ENTRY = resolve(dirname(SELF), SELF.endsWith(".ts") ? "index.ts" : "index.js");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const logPath = (library: Library) => join(library.stateDir, "app.log");

/** The running app, checked against its lock file. */
export async function findRunning(library: Library): Promise<ServerInfo | null> {
  const info = await readServerInfo(library);
  if (!info || !isAlive(info.pid)) return null;
  try {
    const res = await fetch(`${info.url}/api/health`, { signal: AbortSignal.timeout(3000) });
    const body = (await res.json()) as { nonce?: string; ready?: boolean };
    return body.nonce === info.nonce && body.ready ? info : null;
  } catch {
    return null;
  }
}

async function untilRunning(library: Library, alive: () => boolean, ms = 20_000): Promise<ServerInfo | null> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const info = await findRunning(library);
    if (info) return info;
    if (!alive()) return null;
    await sleep(60);
  }
  return null;
}

export async function start(library: Library): Promise<{ info: ServerInfo; started: boolean }> {
  const running = await findRunning(library);
  if (running) return { info: running, started: false };
  if (serviceInstalled(library)) {
    const ok = await systemctl("start", UNIT).then(() => true, () => false);
    const info = ok ? await untilRunning(library, () => true) : null;
    if (info) return { info, started: true };
  }
  await mkdir(library.stateDir, { recursive: true });
  const logFile = openSync(logPath(library), "a");
  const child = spawn(process.execPath, [ENTRY, "serve"], { detached: true, windowsHide: true, stdio: ["ignore", logFile, logFile], cwd: homedir(), env: { ...process.env, MOCKUPS_HOME: library.home } });
  child.unref();
  // If another command started the app at the same moment, this one exits and that one answers.
  let exitedAt = 0;
  child.on("exit", () => (exitedAt = Date.now()));
  const info = await untilRunning(library, () => !exitedAt || Date.now() - exitedAt < 3000);
  if (!info) throw new MockupsError(1, "The app did not start", [`See ${logPath(library)} or run \`mockups logs\`.`]);
  return { info, started: true };
}

export async function stop(library: Library): Promise<boolean> {
  const info = await readServerInfo(library);
  const running = await findRunning(library);
  if (serviceInstalled(library)) await systemctl("stop", UNIT).catch(() => undefined);
  if (running && isAlive(running.pid)) {
    process.kill(running.pid, "SIGTERM");
    const deadline = Date.now() + 6000;
    while (isAlive(running.pid) && Date.now() < deadline) await sleep(50);
    if (isAlive(running.pid)) throw new MockupsError(1, `The app (pid ${running.pid}) did not stop`);
  }
  if (info) await removeServerInfo(library, info.nonce);
  return running !== null;
}

// Start at login (systemd user service) ---------------------------------------

const UNIT = "mockups.service";
const unitPath = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd", "user", UNIT);
const systemctl = (...args: string[]) => run("systemctl", ["--user", ...args]);

/** The service always runs the default library; other homes (tests) start on demand. */
export function serviceInstalled(library: Library): boolean {
  return process.platform === "linux" && !process.env.MOCKUPS_HOME && library.home === defaultHome() && existsSync(unitPath());
}

export async function installService(library: Library): Promise<string> {
  if (process.platform !== "linux") throw usageError("Starting at login is only supported on Linux with systemd for now", ["Commands still start the app when it's needed."]);
  if (process.env.MOCKUPS_HOME) throw usageError("The login service uses the default library; unset MOCKUPS_HOME first");
  const quote = (s: string) => `"${s.replace(/(["\\])/g, "\\$1").replace(/%/g, "%%")}"`;
  await mkdir(dirname(unitPath()), { recursive: true });
  await stop(library);
  await writeFile(
    unitPath(),
    `[Unit]
Description=mockups: design mockups for AI agents

[Service]
ExecStart=${quote(process.execPath)} ${quote(ENTRY)} serve
WorkingDirectory=${PACKAGE_ROOT.replace(/%/g, "%%")}
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
`,
  );
  await systemctl("daemon-reload");
  await systemctl("enable", UNIT);
  await start(library);
  return unitPath();
}

export async function uninstallService(): Promise<boolean> {
  if (!existsSync(unitPath())) return false;
  await systemctl("disable", "--now", UNIT).catch(() => undefined);
  await rm(unitPath(), { force: true });
  await systemctl("daemon-reload");
  return true;
}
