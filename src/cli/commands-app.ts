/** Commands that run and manage the app itself. */
import { spawn } from "node:child_process";
import { existsSync, watchFile } from "node:fs";
import { open } from "node:fs/promises";
import { parse as parsePath } from "node:path";
import { MockupsError, usageError } from "../core/errors.ts";
import { PACKAGE_ROOT } from "../core/set.ts";
import { loadSettings, saveSettings, writeServerInfo, removeServerInfo, type ServerInfo } from "../server/config.ts";
import { emit, flag, int, log, out, parse, text } from "./args.ts";
import { callOn, library } from "./client.ts";
import type { Commands } from "./index.ts";
import { findRunning, installService, logPath, serviceInstalled, start, stop, uninstallService } from "./lifecycle.ts";

const startOptions = { port: text, lan: flag, "no-lan": flag } as const;

const describe = (info: ServerInfo) => [`mockups is running at ${info.url}`, ...(info.lan ? [`On your network: ${info.lan} (open it from the QR code in the app to make changes)`] : [])].join("\n");

/** Applies --port and --lan; they are remembered for the next start. */
async function applySettings(values: ReturnType<typeof parse>["values"]): Promise<boolean> {
  const before = await loadSettings(library);
  const port = int(values, "port") ?? before.port;
  if (port < 1024 || port > 65534) throw usageError("--port must be between 1024 and 65534");
  const lan = values.lan ? true : values["no-lan"] ? false : before.lan;
  if (port === before.port && lan === before.lan) return false;
  await saveSettings(library, { port, lan });
  return true;
}

async function checkWaiting(info: ServerInfo, force: boolean) {
  if (force) return;
  const { waiting } = await callOn(info, "app.status", {});
  if (!waiting.length) return;
  throw new MockupsError(5, `${waiting.length} agent${waiting.length === 1 ? " is" : "s are"} waiting for feedback`, [
    ...waiting.map((w) => `${w.key} · ${w.page}/${w.round} v${w.version}`),
    "They keep waiting until the app is back. Pass --force to stop anyway.",
  ]);
}

/** The end of the log, and with `follow` what is added to it. Windows has no `tail`. */
async function showLog(path: string, lines: number, follow: boolean) {
  let at = 0;
  const added = async () => {
    const file = await open(path, "r");
    try {
      const { size } = await file.stat();
      if (size < at) at = 0; // Started again.
      const bytes = Buffer.alloc(size - at);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, at);
      at += bytesRead;
      return bytes.subarray(0, bytesRead).toString("utf8");
    } finally {
      await file.close();
    }
  };
  const all = (await added()).replace(/\r?\n$/, "").split(/\r?\n/);
  out(all.slice(Math.max(0, all.length - lines)).join("\n"));
  if (!follow) return;
  let turn = Promise.resolve();
  watchFile(path, { interval: 400 }, () => {
    turn = turn.then(async () => void process.stdout.write(await added())).catch(() => undefined);
  });
  await new Promise(() => {});
}

export const appCommands: Commands = {
  async serve(args) {
    const { values } = parse(args, { dev: flag });
    // Next.js finds its files by their path from the working folder, and on Windows there is none between two drives.
    // The drive itself, because a folder in use can't be replaced by an update.
    if (process.platform === "win32") process.chdir(parsePath(PACKAGE_ROOT).root);
    const { port, lan } = await loadSettings(library);
    const { startApp } = await import("../server/http.ts");
    const app = await startApp(library, { port, lan, dev: Boolean(values.dev) });
    await writeServerInfo(library, app.info);
    log(`${new Date().toISOString()} ${describe(app.info)}`);
    const quit = async () => {
      setTimeout(() => process.exit(0), 4000).unref();
      await removeServerInfo(library, app.info.nonce);
      await app.close();
      process.exit(0);
    };
    process.once("SIGTERM", quit);
    process.once("SIGINT", quit);
    return new Promise<void>(() => {});
  },

  async start(args) {
    const { values } = parse(args, startOptions);
    const running = await findRunning(library);
    if ((await applySettings(values)) && running) throw usageError("The app is already running with other settings", ["They're saved: run `mockups restart` to use them."]);
    const { info } = await start(library);
    emit({ url: info.url, lan: info.lan, version: info.version }, () => describe(info));
  },

  async stop(args) {
    const { values } = parse(args, { force: flag });
    const running = await findRunning(library);
    if (running) await checkWaiting(running, Boolean(values.force));
    const stopped = await stop(library);
    emit({ stopped }, () => (stopped ? "Stopped." : "The app wasn't running."));
  },

  async restart(args) {
    const { values } = parse(args, startOptions);
    await applySettings(values);
    await stop(library);
    const { info } = await start(library);
    emit({ url: info.url, lan: info.lan, version: info.version }, () => describe(info));
  },

  async logs(args) {
    const { values } = parse(args, { follow: flag, lines: text });
    const lines = int(values, "lines") ?? 60;
    const service = serviceInstalled(library);
    if (!service && !existsSync(logPath(library))) return out("No log yet.");
    if (!service) return showLog(logPath(library), lines, Boolean(values.follow));
    const options = ["--user", "-u", "mockups", "-o", "cat", "--no-pager", "-n", String(lines), ...(values.follow ? ["-f"] : [])];
    await new Promise<void>((resolve, reject) => spawn("journalctl", options, { stdio: "inherit" }).on("exit", () => resolve()).on("error", reject));
  },

  async service(args) {
    const { positionals } = parse(args);
    switch (positionals[0]) {
      case "install": {
        const path = await installService(library);
        return emit({ installed: true, path }, () => `mockups now starts when you log in (${path}).`);
      }
      case "uninstall": {
        const removed = await uninstallService();
        return emit({ installed: false }, () => (removed ? "mockups no longer starts when you log in." : "The login service wasn't installed."));
      }
      case undefined:
      case "status": {
        const installed = serviceInstalled(library);
        return emit({ installed }, () => (installed ? "mockups starts when you log in." : `mockups starts when a command needs it.${process.platform === "linux" ? " Run `mockups service install` to start it at login." : ""}`));
      }
      default:
        throw usageError("Usage: mockups service install|uninstall|status");
    }
  },

  async setup(args) {
    const { values } = parse(args, { "no-service": flag });
    const { installChromium, launchBrowser } = await import("./render.ts");
    await installChromium();
    await (await launchBrowser()).close();
    const service = process.platform === "linux" && !values["no-service"] && !process.env.MOCKUPS_HOME;
    if (service) await installService(library);
    const { info } = await start(library);
    emit({ ok: true, service, url: info.url }, () => `Chromium works for screenshots.\n${describe(info)}${service ? "\nIt starts when you log in." : ""}`);
  },
};

export async function appStatus() {
  const info = await findRunning(library);
  if (!info) return emit({ running: false, home: library.home }, () => `mockups isn't running. Start it with \`mockups start\`.\nLibrary: ${library.root}`);
  const { waiting, settings, ...rest } = await callOn(info, "app.status", {});
  emit({ running: true, ...rest, settings, waiting }, () =>
    [
      describe(info),
      `Version ${info.version}, since ${info.startedAt}`,
      `Library: ${library.root}`,
      serviceInstalled(library) ? "Starts when you log in" : "Starts when a command needs it",
      ...(waiting.length ? ["Agents waiting for feedback:", ...waiting.map((w) => `  ${w.key} · ${w.page}/${w.round} v${w.version}`)] : []),
    ].join("\n"),
  );
}
