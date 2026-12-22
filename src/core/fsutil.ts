/**
 * File primitives for CONTRACT.md §11: atomic replacement, write locks,
 * and content-hash checks for files agents may also edit by hand.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { z } from "zod";
import { conflictError, MockupsError, validationError } from "./errors.ts";
import { formatIssues } from "./schema.ts";

export const sha256 = (text: string | Uint8Array) => createHash("sha256").update(text).digest("hex");
export const randomToken = (bytes = 16) => randomBytes(bytes).toString("hex");

export async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Renames a file or folder. Windows refuses while any program has something in it open, such as a virus scanner looking
 * at a new file, so there it is tried again for a moment.
 */
export async function move(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rename(from, to);
    } catch (err) {
      const busy = process.platform === "win32" && ["EPERM", "EACCES", "EBUSY"].includes((err as NodeJS.ErrnoException).code ?? "");
      if (!busy || attempt === 12) throw err;
      await new Promise((r) => setTimeout(r, attempt * 15));
    }
  }
}

/** Writes a file by writing a sibling temp file and renaming it over the target. `mode` is for files only the user may read. */
export async function writeAtomic(path: string, content: string | Uint8Array, mode?: number): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${randomToken(6)}.tmp`);
  try {
    await writeFile(tmp, content, { mode });
    await move(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

export const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

export interface LoadedJson<T> {
  value: T;
  /** Hash of the raw text, used to detect hand edits before writing back. */
  hash: string;
}

/** Reads and validates a JSON file. Throws a validation error naming the file. */
export async function readJson<S extends z.ZodType>(path: string, schema: S, label = path): Promise<LoadedJson<z.output<S>>> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    throw new MockupsError(4, `${label} not found`, [String((err as Error).message)]);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    throw validationError(`${label} is not valid JSON`, [(err as Error).message]);
  }
  const result = schema.safeParse(data);
  if (!result.success) throw validationError(`${label} is invalid`, formatIssues(result.error).map((l) => `${label}: ${l}`));
  return { value: result.data, hash: sha256(raw) };
}

/** Writes JSON back, refusing if the file changed since it was read (exit 5). */
export async function writeJsonChecked(path: string, value: unknown, expectedHash: string | null): Promise<void> {
  if (expectedHash !== null) {
    let current: string | null = null;
    try {
      current = await readFile(path, "utf8");
    } catch {
      current = null;
    }
    if (current === null || sha256(current) !== expectedHash) {
      throw conflictError(`${path} changed while it was being updated`, ["Re-run the command."]);
    }
  }
  await writeAtomic(path, toJson(value));
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

const LOCK_STALE_MS = 30_000;
const LOCK_WAIT_MS = 15_000;

/**
 * Runs `fn` while holding `<stateDir>/write.lock` (§11). The lock file is created
 * exclusively; a lock older than 30 s whose process is gone is taken over.
 */
export async function withWriteLock<T>(stateDir: string, fn: () => Promise<T>): Promise<T> {
  await mkdir(stateDir, { recursive: true });
  const lockPath = join(stateDir, "write.lock");
  const nonce = randomToken(8);
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      const handle = await open(lockPath, "wx");
      await handle.writeFile(JSON.stringify({ pid: process.pid, nonce, at: new Date().toISOString() }));
      await handle.close();
      break;
    } catch (err) {
      // Windows says EPERM for a lock that is just being deleted.
      const { code } = err as NodeJS.ErrnoException;
      if (code !== "EEXIST" && !(code === "EPERM" && process.platform === "win32" && Date.now() < deadline)) throw err;
      await takeOverIfStale(lockPath);
      if (Date.now() > deadline) throw conflictError("The mockup set is locked by another mockups process", [lockPath]);
      await new Promise((r) => setTimeout(r, 40 + Math.random() * 60));
    }
  }
  try {
    return await fn();
  } finally {
    try {
      const held = JSON.parse(await readFile(lockPath, "utf8")) as { nonce?: string };
      if (held.nonce === nonce) await rm(lockPath, { force: true });
    } catch {
      // Already gone.
    }
  }
}

async function takeOverIfStale(lockPath: string): Promise<void> {
  try {
    const [raw, info] = await Promise.all([readFile(lockPath, "utf8"), stat(lockPath)]);
    if (Date.now() - info.mtimeMs <= LOCK_STALE_MS) return;
    let pid: unknown;
    try {
      pid = (JSON.parse(raw) as { pid?: unknown }).pid;
    } catch {
      pid = undefined; // Half-written by a process that died.
    }
    if (typeof pid !== "number" || !isAlive(pid)) await rm(lockPath, { force: true });
  } catch {
    // The lock vanished between the calls; the next attempt will take it.
  }
}

export { isAlive };
