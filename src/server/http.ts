/**
 * The two origins of the app (CONTRACT.md §10, §12): the app itself (API and
 * Next.js UI) and a read-only origin for mockup files, so mockups can't reach the app.
 */
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { basename, extname, join } from "node:path";
import { MockupsError } from "../core/errors.ts";
import { exists, randomToken, toJson } from "../core/fsutil.ts";
import { IMAGE_LIMITS, imageMime, megabytes } from "../core/image.ts";
import { addImage, readImage } from "../core/image-store.ts";
import type { Library, SetRef } from "../core/library.ts";
import { ID_PATTERN } from "../core/schema.ts";
import { MockupSet, safeRealpath } from "../core/set.ts";
import { setHost } from "../core/urls.ts";
import { buildId, VERSION, type ServerInfo } from "./config.ts";
import { hubStatus } from "./inbox.ts";
import { Hub, type HubEvent } from "./hub.ts";
import type { Agent } from "./presence.ts";
import { findOp, parseInput, type Access } from "./rpc.ts";
import { loadUi } from "./ui.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};
/** Scripts for mockups, served from `/_mockups/`. The build copies them next to this file. */
const SCRIPTS = new Set(["runtime.js", "frame.js"]);
/** Opened on its own an image is only a picture: no scripts, no origin, and other origins can't embed it. */
const PICTURE_HEADERS = { "Content-Security-Policy": "default-src 'none'; sandbox", "Cross-Origin-Resource-Policy": "same-origin" };
/** Goes at the end of a framed mockup, so the page's own listeners come first. */
const FRAME_SCRIPT = Buffer.from('\n<script src="/_mockups/frame.js"></script>\n');

function lanAddress(): string | null {
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  }
  return null;
}

const isLocal = (req: IncomingMessage) => /^(?:::1|(?:::ffff:)?127\.)/.test(req.socket.remoteAddress ?? "");

/**
 * Where a proxy on this computer serves the app, without the port: `https://10.0.0.4`. It has to keep both port numbers.
 * Another site can't send these headers without asking first, and nobody else on the network is believed.
 */
export function proxyOrigin(req: IncomingMessage, port: number): string | null {
  const { "x-forwarded-host": host, "x-forwarded-proto": proto } = req.headers;
  if (!isLocal(req) || typeof host !== "string" || (proto !== "http" && proto !== "https")) return null;
  const [, name, at] = /^([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?):(\d+)$/i.exec(host) ?? [];
  return name && Number(at) === port ? `${proto}://${name}` : null;
}

function send(res: ServerResponse, status: number, body: string | Buffer, type = "text/plain; charset=utf-8", extra: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra });
  res.end(body);
}
const sendJson = (res: ServerResponse, status: number, value: unknown) => send(res, status, toJson(value ?? null), "application/json; charset=utf-8");

function sendError(res: ServerResponse, err: unknown) {
  if (res.headersSent) return res.end();
  if (err instanceof MockupsError) {
    const status = { 0: 500, 1: 400, 2: 422, 3: 408, 4: 404, 5: 409 }[err.code];
    return sendJson(res, status, { error: err.message, details: err.details, code: err.code });
  }
  console.error(err);
  return sendJson(res, 500, { error: "Internal error", details: [], code: 1 });
}

async function readBytes(req: IncomingMessage, limit: number, message = "Request body too large"): Promise<Buffer> {
  // Said before anything is read, so the sender gets the answer instead of a closed connection.
  if (Number(req.headers["content-length"]) > limit) throw new MockupsError(1, message);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new MockupsError(1, message);
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const body = await readBytes(req, 2 * 1024 * 1024);
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw new MockupsError(1, "Body is not valid JSON");
  }
}

/** Splits a URL path into decoded segments, rejecting traversal and odd encodings. */
function segments(pathname: string): string[] | null {
  const out: string[] = [];
  for (const part of pathname.split("/").filter(Boolean)) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(part);
    } catch {
      return null;
    }
    if (decoded === "." || decoded === ".." || /[/\\\0]/.test(decoded)) return null;
    out.push(decoded);
  }
  return out;
}

/** Browsers only name the destination on this computer; on the network the frame id in the URL tells. */
const isFramed = (req: IncomingMessage) => req.headers["sec-fetch-dest"] === "iframe" || new URL(req.url ?? "/", "http://x").searchParams.has("mk");

async function serveFile(req: IncomingMessage, res: ServerResponse, root: string, rel: string[], framers: string) {
  const real = await safeRealpath(root, join(root, ...rel));
  // Feedback lies between the mockups, but is the user's, and a mockup must not read it (§12).
  if (!real || basename(real).toLowerCase() === "feedback.json") return send(res, 404, "Not found");
  // Browsers always revalidate, but an unchanged file isn't sent again.
  const info = await stat(real);
  const type = MIME[extname(real).toLowerCase()] ?? "application/octet-stream";
  const framed = type === MIME[".html"] && isFramed(req);
  const etag = `"${info.size.toString(36)}-${info.mtimeMs.toString(36)}${framed ? "-framed" : ""}"`;
  const headers = { "Cache-Control": "no-cache", ETag: etag, Vary: "Sec-Fetch-Dest", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": framers };
  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  const file = await readFile(real);
  const body = framed ? Buffer.concat([file, FRAME_SCRIPT]) : file;
  res.writeHead(200, { ...headers, "Content-Type": type, "Content-Length": body.length });
  res.end(req.method === "HEAD" ? undefined : body);
}

function listen(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", (err: NodeJS.ErrnoException) =>
      reject(err.code === "EADDRINUSE" ? new MockupsError(5, `Port ${port} is already in use`, ["Choose another with `mockups start --port <n>` (the next port is used too)."]) : err),
    );
    server.listen(port, host, () => resolve());
  });
}

export interface AppOptions {
  port: number;
  lan: boolean;
  /** Next.js development mode, for working on the app itself. */
  dev?: boolean;
  /** Serve only the API and mockup files (tests). */
  headless?: boolean;
}

export interface RunningApp {
  hub: Hub;
  info: ServerInfo;
  close(): Promise<void>;
}

export async function startApp(library: Library, opts: AppOptions): Promise<RunningApp> {
  const token = randomToken(24);
  const lanIp = opts.lan ? lanAddress() : null;
  if (opts.lan && !lanIp) throw new MockupsError(1, "No network address was found for --lan");
  const bind = opts.lan ? "0.0.0.0" : "127.0.0.1";
  const contentPort = opts.port + 1;
  const hosts = ["localhost", "127.0.0.1", ...(lanIp ? [lanIp] : [])];
  const appHosts = new Set(hosts.map((h) => `${h}:${opts.port}`));
  // Whoever frames a mockup can ask the frame script what is in it, so only the app may, and pages of the same set.
  const framers = `frame-ancestors 'self' ${hosts.map((h) => `http://${h}:${opts.port}`).join(" ")}`;
  const contentHosts = new Set(hosts.map((h) => `${h}:${contentPort}`));
  const hub = new Hub(library);

  let ui: { handle: RequestListener; close(): Promise<void> } | null = null;

  const app = createServer(async (req, res) => {
    try {
      const host = req.headers.host ?? "";
      if (!appHosts.has(host)) return send(res, 421, "Unexpected Host");
      const { pathname } = new URL(req.url ?? "/", "http://x");
      if (pathname.startsWith("/api/")) return await api(req, res, pathname.slice(5), host);
      if (pathname === "/hub/status" && req.method === "GET") return sendJson(res, 200, hubStatus(await hub.inbox()));
      if (!ui) return send(res, 503, "The app is starting. Reload in a moment.", undefined, { "Retry-After": "1" });
      // The UI hands the token only to this computer; others get it from the QR code's link.
      delete req.headers["x-mockups-local"];
      delete req.headers["x-mockups-content"];
      if (isLocal(req)) req.headers["x-mockups-local"] = "1";
      const outside = proxyOrigin(req, opts.port);
      if (outside) req.headers["x-mockups-content"] = `${outside}:${contentPort}`;
      const frames = outside ? `${outside}:${contentPort}` : `http://*.localhost:${contentPort} http://${host.slice(0, host.lastIndexOf(":"))}:${contentPort}`;
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'self'; script-src 'self' 'unsafe-inline'${opts.dev ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; frame-src ${frames}; connect-src 'self'${opts.dev ? ` ws://${host}` : ""}; frame-ancestors 'none'`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Referrer-Policy", "same-origin");
      ui.handle(req, res);
    } catch (err) {
      sendError(res, err);
    }
  });

  async function api(req: IncomingMessage, res: ServerResponse, path: string, host: string) {
    if (req.method === "GET" && path === "health") return sendJson(res, 200, { ok: true, version: VERSION, nonce: info.nonce, home: library.home, ready: ui !== null || Boolean(opts.headless) });
    if (req.method === "GET" && path === "events") return events(req, res);
    if (req.method === "GET" && path.startsWith("pictures/")) return picture(req, res, path.slice(9));
    if (path.startsWith("images/")) return images(req, res, segments(path.slice(7)), host);
    if (!path.startsWith("rpc/")) return sendJson(res, 404, { error: "Not found", details: [], code: 4 });
    if (req.method !== "POST") return send(res, 405, "Method not allowed", undefined, { Allow: "POST" });

    const name = path.slice(4);
    if (!allowed(req, res, host, "application/json", () => findOp(name).access)) return;
    const { run } = findOp(name);

    const input = parseInput(name, await readBody(req));
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    const agent = agentOf(req);
    const { ref } = input as { ref?: SetRef };
    // Waiting for the user isn't working.
    if (agent && ref && name !== "round.wait") hub.seen(ref, agent);
    sendJson(res, 200, await run(hub, input, abort.signal, agent));
  }

  /** The checks of every POST (§12). Answers the request itself when one fails. */
  function allowed(req: IncomingMessage, res: ServerResponse, host: string, type: string, accessOf: () => Access): boolean {
    const deny = (status: number, error: string) => {
      sendJson(res, status, { error, details: [], code: 1 });
      return false;
    };
    // Browsers always send Origin with a POST; the CLI has none.
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://${host}`) return deny(403, "Unexpected Origin");
    // Neither type can be sent from another site without asking first.
    if (!String(req.headers["content-type"] ?? "").startsWith(type)) return deny(415, `Use ${type}`);
    const access = accessOf();
    if (access !== "read" && req.headers["x-mockups-token"] !== token) return deny(403, "This device can look but not make changes. Open the app from its QR code to get access.");
    if (access === "local" && !isLocal(req)) return deny(403, "Only available on the computer running mockups");
    return true;
  }

  /** Images for feedback: `POST images/<project>/<set>` with the bytes, `GET images/<project>/<set>/<name>`. */
  async function images(req: IncomingMessage, res: ServerResponse, parts: string[] | null, host: string) {
    const [project = "", set = "", name, ...rest] = parts ?? [];
    if (!parts || rest.length) return sendJson(res, 404, { error: "Not found", details: [], code: 4 });
    const allow = name === undefined ? "POST" : "GET";
    if (req.method !== allow) return send(res, 405, "Method not allowed", undefined, { Allow: allow });
    if (name === undefined) {
      if (!allowed(req, res, host, "application/octet-stream", () => "write")) return;
      const bytes = await readBytes(req, IMAGE_LIMITS.bytes, `The image is too large; the limit is ${megabytes(IMAGE_LIMITS.bytes)}`);
      return sendJson(res, 200, await addImage(await library.open({ project, set }), bytes));
    }
    const bytes = await readImage(await library.open({ project, set }), name);
    const headers = { ...PICTURE_HEADERS, "Cache-Control": "private, no-cache", ETag: `"${name}"`, "X-Content-Type-Options": "nosniff" };
    if (req.headers["if-none-match"] === headers.ETag) return void res.writeHead(304, headers).end();
    return send(res, 200, bytes, imageMime(name), headers);
  }

  /** Pictures of mockups. Their name says exactly what is in them, so a browser keeps them. */
  async function picture(req: IncomingMessage, res: ServerResponse, name: string) {
    const bytes = await hub.pictures.read(name.replace(/\.png$/, ""));
    if (!bytes) return sendJson(res, 404, { error: "Not found", details: [], code: 4 });
    return send(res, 200, bytes, MIME[".png"], { ...PICTURE_HEADERS, "Cache-Control": "private, max-age=31536000, immutable" });
  }

  /** The CLI says where it runs, so the app can show which set an agent is working on. */
  function agentOf(req: IncomingMessage): Agent | null {
    const header = req.headers["x-mockups-agent"];
    if (typeof header !== "string" || req.headers["x-mockups-token"] !== token) return null;
    try {
      const { branch, root } = JSON.parse(decodeURIComponent(header)) as Partial<Agent>;
      return { branch: typeof branch === "string" ? branch : null, root: typeof root === "string" ? root : null };
    } catch {
      return null; // A malformed hint is not worth failing the call.
    }
  }

  const streams = new Set<ServerResponse>();
  function events(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    // The nonce tells an open page that the app restarted.
    res.write(`retry: 1000\ndata: ${JSON.stringify({ type: "hello", nonce: info.nonce })}\n\n`);
    const forward = (e: HubEvent) => void res.write(`data: ${JSON.stringify(e)}\n\n`);
    hub.events.on("event", forward);
    streams.add(res);
    req.on("close", () => {
      hub.events.off("event", forward);
      streams.delete(res);
    });
  }
  const keepAlive = setInterval(() => {
    for (const s of streams) s.write(": ping\n\n");
  }, 25_000);

  const content = createServer(async (req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed", undefined, { Allow: "GET, HEAD" });
      const host = req.headers.host ?? "";
      const parts = segments(new URL(req.url ?? "/", "http://x").pathname);
      const known = contentHosts.has(host);
      const outside = proxyOrigin(req, contentPort);
      const mayFrame = outside ? `${framers} ${outside}:${opts.port}` : framers;
      if (!known && !(host.endsWith(`.localhost:${contentPort}`) && isLocal(req))) return send(res, 421, "Unexpected Host");
      if (!parts) return send(res, 404, "Not found");
      if (parts.length === 2 && parts[0] === "_mockups" && SCRIPTS.has(parts[1]!)) {
        return send(res, 200, req.method === "HEAD" ? "" : await readFile(new URL(parts[1]!, import.meta.url)), MIME[".js"]);
      }
      // /s/<project>/<set>/m/<path>  or  /s/<project>/<set>/v/<page>/<round>/<N>/<path>
      const [s, project, name, kind, ...rest] = parts;
      if (s !== "s" || !project || !name || !ID_PATTERN.test(project) || !ID_PATTERN.test(name)) return send(res, 404, "Not found");
      // A set's own origin serves only that set.
      if (!known && host !== `${setHost({ project, set: name })}:${contentPort}`) return send(res, 404, "Not found");
      const set = new MockupSet(library.setDir({ project, set: name }));
      const open = (root: string, [top, ...path]: string[]) => (top === "pages" || top === "shared" ? serveFile(req, res, join(root, top), path, mayFrame) : send(res, 404, "Not found"));
      if (kind === "m") return await open(set.dir, rest);
      const [page, round, version, ...inside] = rest;
      if (kind === "v" && page && round && version && ID_PATTERN.test(page) && ID_PATTERN.test(round) && /^\d+$/.test(version)) return await open(set.snapshotDir(page, round, Number(version)), inside);
      return send(res, 404, "Not found");
    } catch (err) {
      sendError(res, err);
    }
  });

  const info: ServerInfo = {
    pid: process.pid,
    nonce: randomToken(16),
    home: library.home,
    url: `http://localhost:${opts.port}`,
    contentPort,
    lan: lanIp ? `http://${lanIp}:${opts.port}` : null,
    token,
    version: VERSION,
    build: buildId(),
    startedAt: new Date().toISOString(),
  };
  hub.info = info;

  const close = async () => {
    clearInterval(keepAlive);
    hub.close();
    for (const s of streams) s.end();
    const done = Promise.all([app, content].map((s) => new Promise((r) => s.close(r))));
    app.closeAllConnections();
    content.closeAllConnections();
    await done;
    await ui?.close();
  };
  try {
    await listen(app, bind, opts.port);
    await listen(content, bind, contentPort);
    await hub.start();
    if (!opts.headless) ui = await loadUi(hub, app, { dev: Boolean(opts.dev), port: opts.port });
  } catch (err) {
    clearInterval(keepAlive);
    hub.close();
    app.close();
    content.close();
    throw err;
  }
  return { hub, info, close };
}
