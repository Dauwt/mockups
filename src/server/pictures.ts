/**
 * Pictures of mockups, for cards and thumbnails (CONTRACT.md §10): a page with many previews would otherwise run as many
 * whole mockups at once. A picture is named after everything that decides what is in it, the files included, so a wrong one
 * can't be shown. They are made in the background by a process of their own (picture-worker.ts), kept in
 * `<home>/state/pictures/`, and can be deleted at any time. Until one is ready, while an agent is changing the files, and
 * wherever the browser that makes them is missing, the page shows the live mockup.
 */
import { fork, type ChildProcess } from "node:child_process";
import { mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "../core/fsutil.ts";
import { refKey, type Library, type SetRef } from "../core/library.ts";
import { MockupSet } from "../core/set.ts";
import type { Picture } from "../core/views.ts";

/** Change it when pictures should be made again. */
const FORMAT = 1;
/** Files that changed this recently are likely to change again. */
const SETTLED_MS = 10_000;
/** Enough for a few hundred rounds. The oldest go first, and are made again when they are needed. */
const MOST = 3000;
const NAME = /^[0-9a-f]{32}$/;

export interface PictureOf {
  ref: SetRef;
  page: string;
  round: string;
  /** `null` for the live files. */
  version: number | null;
  /** The mockup on the content origin. */
  url: string;
  /** The size it is laid out at. */
  viewport: { width: number; height: number };
  /** The largest it is shown, in pixels of a dense screen. It always covers this. */
  box: { width: number; height: number };
}
export interface PictureJob {
  id: string;
  url: string;
  path: string;
  width: number;
  height: number;
  scale: number;
}
export type PictureAnswer = { id: string; ok: boolean } | { missing: true };

async function list(dir: string): Promise<{ path: string; size: number; at: number }[]> {
  const files = (await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])).filter((f) => !f.isDirectory());
  return Promise.all(files.map(async (f) => {
    const path = join(f.parentPath, f.name);
    const { size, mtimeMs } = await stat(path);
    return { path, size, at: mtimeMs };
  }));
}

export class Pictures {
  readonly #library: Library;
  readonly #made: (ids: string[]) => void;
  readonly #ready = new Set<string>();
  readonly #asked = new Set<string>();
  /** Couldn't be made, for example without a network. Tried again after a restart. */
  readonly #failed = new Set<string>();
  readonly #live = new Map<string, Promise<{ key: string; changed: number }>>();
  #worker: ChildProcess | null = null;
  #off = false;
  #news: string[] = [];
  #timer: NodeJS.Timeout | null = null;

  /** `made` hears of new pictures, a few at a time. */
  constructor(library: Library, made: (ids: string[]) => void) {
    this.#library = library;
    this.#made = made;
  }
  get dir() {
    return join(this.#library.stateDir, "pictures");
  }
  #path = (id: string) => join(this.dir, `${id}.png`);

  async start(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const all = (await readdir(this.dir)).filter((f) => f.endsWith(".png") && NAME.test(f.slice(0, -4)));
    let kept = all;
    if (all.length > MOST) {
      const aged = await Promise.all(all.map(async (f) => ({ f, at: (await stat(join(this.dir, f))).mtimeMs })));
      kept = aged.sort((a, b) => b.at - a.at).slice(0, MOST * 0.8).map((x) => x.f);
      const keep = new Set(kept);
      await Promise.all(all.filter((f) => !keep.has(f)).map((f) => rm(join(this.dir, f), { force: true })));
    }
    for (const f of kept) this.#ready.add(f.slice(0, -4));
  }
  close() {
    this.#off = true;
    if (this.#timer) clearTimeout(this.#timer);
    this.#worker?.kill();
  }

  /** The picture of a mockup, which is asked for when there is none. */
  async of({ ref, page, round, version, url, viewport, box }: PictureOf): Promise<Picture | null> {
    const files = await this.#filesOf(ref, page, round, version);
    if (!files) return null;
    const { pathname, search } = new URL(url);
    const id = sha256(JSON.stringify([FORMAT, pathname + search, viewport, box, files.key])).slice(0, 32);
    if (this.#ready.has(id)) return { id, ready: true };
    if (this.#off || this.#failed.has(id) || Date.now() - files.changed < SETTLED_MS) return null;
    if (!this.#asked.has(id)) {
      this.#asked.add(id);
      const { width, height } = viewport;
      this.#send({ id, url, path: this.#path(id), width, height, scale: Math.min(2, Math.max(box.width / width, box.height / height)) });
    }
    return { id, ready: false };
  }

  /** Tells the files a mockup is made of from any other ones. A live mockup uses its round's folder and `shared/` (§2). */
  async #filesOf(ref: SetRef, page: string, round: string, version: number | null): Promise<{ key: string; changed: number } | null> {
    const set = new MockupSet(this.#library.setDir(ref));
    if (version !== null) {
      // A presented version never changes, but a set that was deleted and made again has the same addresses.
      const at = await stat(join(set.snapshotDir(page, round, version), "resolved.json")).catch(() => null);
      return at && { key: String(at.mtimeMs), changed: 0 };
    }
    const key = `${refKey(ref)}/${page}/${round}`;
    let live = this.#live.get(key);
    if (!live) {
      live = Promise.all([list(join(set.dir, "pages", page, round)), list(set.sharedDir)]).then((all) => {
        const files = all.flat().filter((f) => !f.path.endsWith("feedback.json"));
        return { key: sha256(files.map((f) => `${f.path} ${f.size} ${f.at}`).sort().join("\n")), changed: Math.max(0, ...files.map((f) => f.at)) };
      });
      this.#live.set(key, live);
      live.catch(() => this.#live.delete(key));
    }
    return live.catch(() => null);
  }
  /** Files of a set changed; without one, of any. */
  changed(key?: string) {
    if (key === undefined) return this.#live.clear();
    for (const k of this.#live.keys()) if (k.startsWith(`${key}/`)) this.#live.delete(k);
  }

  async read(id: string): Promise<Buffer | null> {
    if (!NAME.test(id) || !this.#ready.has(id)) return null;
    const bytes = await readFile(this.#path(id)).catch(() => null);
    if (!bytes) this.#ready.delete(id); // Deleted meanwhile; the next page asks for it again.
    return bytes;
  }

  #send(job: PictureJob) {
    if (!this.#worker) {
      const worker = fork(fileURLToPath(new URL(`./picture-worker${extname(import.meta.url)}`, import.meta.url)), { windowsHide: true, stdio: ["ignore", "ignore", "inherit", "ipc"] });
      worker.on("message", (answer: PictureAnswer) => {
        if ("missing" in answer) this.#off = true;
        else this.#done(answer);
      });
      worker.on("error", () => (this.#off = true));
      // It leaves when it has nothing to do. Whatever was asked at that moment is asked again by the next page.
      worker.on("exit", (code) => {
        if (code) for (const id of this.#asked) this.#failed.add(id);
        this.#asked.clear();
        if (this.#worker === worker) this.#worker = null;
      });
      worker.unref();
      worker.channel?.unref();
      this.#worker = worker;
    }
    this.#worker.send(job, () => {});
  }

  #done({ id, ok }: { id: string; ok: boolean }) {
    this.#asked.delete(id);
    if (!ok) return void this.#failed.add(id);
    this.#ready.add(id);
    this.#news.push(id);
    this.#timer ??= setTimeout(() => {
      this.#timer = null;
      this.#made(this.#news.splice(0));
    }, 250);
  }
}
