/**
 * Watches the library for edits agents make directly to files. Snapshots and
 * other tool state (`.mockups/`) only change through the app, so they're skipped.
 */
import { watch, type FSWatcher } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";

type OnChange = (paths: string[]) => void;

const ignored = (rel: string) => rel.split(sep).some((part) => part.startsWith("."));

export class LibraryWatcher {
  private readonly root: string;
  private readonly onChange: OnChange;
  private readonly dirs = new Map<string, FSWatcher>();
  private readonly pending = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(root: string, onChange: OnChange) {
    this.root = root;
    this.onChange = onChange;
  }

  async start(): Promise<void> {
    await mkdir(this.root, { recursive: true });
    if (process.platform === "linux") return this.add(this.root, false);
    // macOS and Windows watch whole trees natively.
    this.dirs.set(this.root, watch(this.root, { recursive: true }, (_e, name) => name && this.queue(String(name))));
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    for (const w of this.dirs.values()) w.close();
    this.dirs.clear();
  }

  /** Watches a folder and everything under it. `announce` reports files that were there before the watch began. */
  private async add(dir: string, announce: boolean): Promise<void> {
    if (this.closed || this.dirs.has(dir)) return;
    try {
      const watcher = watch(dir, (event, name) => {
        if (!name) return;
        const path = join(dir, String(name));
        const rel = relative(this.root, path);
        if (ignored(rel)) return;
        this.queue(rel);
        if (event === "rename") void this.add(path, true);
      });
      watcher.on("error", () => this.drop(dir));
      this.dirs.set(dir, watcher);
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        const rel = relative(this.root, path);
        if (ignored(rel)) continue;
        if (entry.isDirectory()) await this.add(path, announce);
        else if (announce) this.queue(rel);
      }
    } catch {
      this.drop(dir); // A file, or a folder that is already gone.
    }
  }

  private drop(dir: string) {
    this.dirs.get(dir)?.close();
    this.dirs.delete(dir);
  }

  private queue(rel: string) {
    if (ignored(rel)) return;
    this.pending.add(rel.split(sep).join("/"));
    this.timer ??= setTimeout(() => {
      this.timer = null;
      const paths = [...this.pending];
      this.pending.clear();
      this.onChange(paths);
    }, 80);
  }
}
