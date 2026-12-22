/** Runs the Next.js UI inside this process, so its pages read from the hub directly. */
import type { RequestListener, Server } from "node:http";
import { createRequire } from "node:module";
import { MockupsError } from "../core/errors.ts";
import { buildId, WEB_DIR } from "./config.ts";
import type { Hub } from "./hub.ts";

interface NextApp {
  prepare(): Promise<void>;
  getRequestHandler(): RequestListener;
  getUpgradeHandler(): (...args: unknown[]) => Promise<void>;
  close(): Promise<void>;
}
type CreateNext = (options: { dev: boolean; dir: string; port: number; hostname: string; httpServer: Server; quiet: boolean }) => NextApp;

declare global {
  /** Read by web/lib/hub.ts. Next.js bundles its own modules, so the instance is shared this way. */
  var __mockupsHub: Hub | undefined;
}

export async function loadUi(hub: Hub, httpServer: Server, opts: { dev: boolean; port: number }) {
  if (!opts.dev && buildId() === "none") throw new MockupsError(1, "The app's UI isn't built", ["Run `npm run build` in the mockups repo."]);
  globalThis.__mockupsHub = hub;
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  Object.assign(process.env, { NODE_ENV: opts.dev ? "development" : "production" });
  const createNext = createRequire(import.meta.url)("next") as CreateNext;
  const next = createNext({ dev: opts.dev, dir: WEB_DIR, port: opts.port, hostname: "localhost", httpServer, quiet: true });
  await next.prepare();
  if (opts.dev) httpServer.on("upgrade", next.getUpgradeHandler());
  return { handle: next.getRequestHandler(), close: () => next.close() };
}
