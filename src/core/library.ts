/**
 * The library (CONTRACT.md §2): every project and mockup set on this computer,
 * stored as plain files under one folder.
 *
 *   <home>/library/<project>/project.json
 *   <home>/library/<project>/<set>/          one mockup set (set.ts)
 *   <home>/trash/<id>/{entry.json,set/}      deleted sets, recoverable
 *   <home>/state/                            lock file, log, settings, bindings
 */
import { cp, lstat, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { conflictError, notFoundError, usageError } from "./errors.ts";
import { exists, move, randomToken, readJson, toJson, withWriteLock, writeAtomic } from "./fsutil.ts";
import { IMAGE_NAME } from "./image.ts";
import { init, updateManifest, type NewSet } from "./ops.ts";
import type { Workspace } from "./repo.ts";
import { ID_PATTERN, projectMeta, setMeta, trashEntry, type ProjectMeta, type SetMeta, type TrashEntry } from "./schema.ts";
import { isInside, MockupSet, withSetLock } from "./set.ts";
import { MAX_ID, slug } from "./slug.ts";

/** `MOCKUPS_HOME`, or `$XDG_DATA_HOME/mockups`, or `~/.local/share/mockups`. */
export function defaultHome(): string {
  if (process.env.MOCKUPS_HOME) return resolve(process.env.MOCKUPS_HOME);
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "mockups");
}

const RESERVED_PROJECTS = new Set(["api", "assets", "_next"]);

export interface SetRef {
  project: string;
  set: string;
}
export const refKey = (r: SetRef) => `${r.project}/${r.set}`;

export function parseRef(text: string): SetRef {
  const parts = text.split("/");
  if (parts.length !== 2 || !parts.every((p) => ID_PATTERN.test(p))) throw usageError(`Invalid mockup set "${text}"`, ["Use <project>/<set>, e.g. shop/web-app."]);
  return { project: parts[0]!, set: parts[1]! };
}

function checkNewId(id: string, what: string) {
  if (!ID_PATTERN.test(id) || id.endsWith("-") || id.includes("--") || id.length > MAX_ID) {
    throw usageError(`Invalid ${what} id "${id}"`, [`Use lowercase kebab-case, at most ${MAX_ID} characters.`]);
  }
}

export interface ProjectEntry extends ProjectMeta {
  sets: string[];
}

export class Library {
  readonly home: string;
  constructor(home = defaultHome()) {
    this.home = home;
  }
  get root() {
    return join(this.home, "library");
  }
  get trashDir() {
    return join(this.home, "trash");
  }
  get stateDir() {
    return join(this.home, "state");
  }
  projectDir(project: string) {
    return join(this.root, project);
  }
  setDir(ref: SetRef) {
    return join(this.root, ref.project, ref.set);
  }
  private metaPath(ref: SetRef) {
    return join(this.setDir(ref), ".mockups", "set.json");
  }
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    return withWriteLock(this.stateDir, fn);
  }

  // Reading ---------------------------------------------------------------

  async projects(): Promise<ProjectEntry[]> {
    if (!(await exists(this.root))) return [];
    const out: ProjectEntry[] = [];
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !ID_PATTERN.test(entry.name)) continue;
      const path = join(this.root, entry.name, "project.json");
      if (!(await exists(path))) continue;
      const { value } = await readJson(path, projectMeta, `${entry.name}/project.json`);
      const sets: string[] = [];
      for (const s of await readdir(join(this.root, entry.name), { withFileTypes: true })) {
        if (s.isDirectory() && ID_PATTERN.test(s.name) && (await exists(join(this.root, entry.name, s.name, "mockups.json")))) sets.push(s.name);
      }
      out.push({ ...value, id: entry.name, sets: sets.sort() });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async project(id: string): Promise<ProjectEntry> {
    const found = (await this.projects()).find((p) => p.id === id);
    if (!found) throw notFoundError(`Project "${id}" does not exist`, ["Run `mockups list` to see the projects."]);
    return found;
  }

  async open(ref: SetRef): Promise<MockupSet> {
    if (!ID_PATTERN.test(ref.project) || !ID_PATTERN.test(ref.set) || !(await exists(join(this.setDir(ref), "mockups.json")))) {
      throw notFoundError(`Mockup set "${refKey(ref)}" does not exist`, ["Run `mockups list` to see the sets, or create one with `mockups new`."]);
    }
    return new MockupSet(this.setDir(ref));
  }

  async meta(ref: SetRef): Promise<SetMeta> {
    const path = this.metaPath(ref);
    if (!(await exists(path))) return { schema: 1, createdAt: new Date(0).toISOString() };
    return (await readJson(path, setMeta, `${refKey(ref)}: .mockups/set.json`)).value;
  }

  async projectOf(workspace: Pick<Workspace, "repos">): Promise<ProjectEntry | null> {
    const projects = await this.projects();
    // Most portable identity first, so a git remote beats a folder path.
    for (const repo of workspace.repos) {
      const found = projects.find((p) => p.repos.includes(repo));
      if (found) return found;
    }
    return null;
  }

  // Choosing the set a command works on -------------------------------------

  private get bindingsPath() {
    return join(this.stateDir, "bindings.json");
  }
  private async bindings(): Promise<Record<string, string>> {
    try {
      return JSON.parse(await readFile(this.bindingsPath, "utf8")) as Record<string, string>;
    } catch {
      return {};
    }
  }

  /** Remembers the set used in a worktree (`mockups use`). Bindings of deleted folders are dropped. */
  async bind(root: string, ref: SetRef): Promise<void> {
    await this.open(ref);
    await this.locked(async () => {
      const kept: Record<string, string> = {};
      for (const [path, key] of Object.entries(await this.bindings())) if (await exists(path)) kept[path] = key;
      kept[root] = refKey(ref);
      await writeAtomic(this.bindingsPath, toJson(kept));
    });
  }

  /** `--set`, then the worktree's binding, then the project's only active set. */
  async resolve(workspace: Workspace, explicit?: string): Promise<SetRef> {
    if (explicit?.includes("/")) {
      const ref = parseRef(explicit);
      await this.open(ref);
      return ref;
    }
    const project = await this.projectOf(workspace);
    if (explicit) {
      if (!project) throw notFoundError("This folder doesn't belong to a project yet", ["Name the set in full: <project>/<set>."]);
      const ref = { project: project.id, set: explicit };
      await this.open(ref);
      return ref;
    }
    const bindings = await this.bindings();
    for (let dir = workspace.cwd; ; dir = dirname(dir)) {
      const key = bindings[dir];
      if (key) {
        const ref = parseRef(key);
        if (await exists(join(this.setDir(ref), "mockups.json"))) return ref;
      }
      if (dirname(dir) === dir) break;
    }
    if (!project) throw notFoundError("No mockup set for this folder", ["Create one with `mockups new <set> --name <name>`, or pick one with `mockups use <project>/<set>`."]);
    const active: string[] = [];
    for (const set of project.sets) if (!(await this.meta({ project: project.id, set })).archivedAt) active.push(set);
    if (active.length === 1) return { project: project.id, set: active[0]! };
    throw usageError(active.length ? `${project.name} has several mockup sets` : `${project.name} has no active mockup set`, [
      ...active.map((s) => `mockups use ${project.id}/${s}`),
      "Or create one with `mockups new <set> --name <name>`.",
    ]);
  }

  // Writing -----------------------------------------------------------------

  async createProject(id: string, name: string, repos: string[]): Promise<ProjectMeta> {
    checkNewId(id, "project");
    if (RESERVED_PROJECTS.has(id)) throw usageError(`"${id}" is a reserved name`);
    return this.locked(async () => {
      const path = join(this.projectDir(id), "project.json");
      if (await exists(path)) throw conflictError(`Project "${id}" already exists`);
      const value: ProjectMeta = { schema: 1, id, name, repos, createdAt: new Date().toISOString() };
      await writeAtomic(path, toJson(value));
      return value;
    });
  }

  /** The workspace's project, created on first use. */
  async ensureProject(workspace: Workspace): Promise<ProjectMeta> {
    const existing = await this.projectOf(workspace);
    if (existing) return existing;
    // The remote alone identifies a repo; without one, its folder does.
    const repos = workspace.repos.slice(0, 1);
    const base = slug(workspace.name);
    const taken = new Set([...(await this.projects()).map((p) => p.id), ...RESERVED_PROJECTS]);
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base.slice(0, MAX_ID - 4)}-${n}`;
    return this.createProject(id, workspace.name, repos);
  }

  async updateProject(id: string, patch: { name?: string; addRepos?: string[] }): Promise<ProjectMeta> {
    return this.locked(async () => {
      const { sets: _sets, ...current } = await this.project(id);
      const repos = [...new Set([...current.repos, ...(patch.addRepos ?? [])])];
      const value: ProjectMeta = { ...current, repos, ...(patch.name ? { name: patch.name } : {}) };
      await writeAtomic(join(this.projectDir(id), "project.json"), toJson(value));
      return value;
    });
  }

  private async writeMeta(ref: SetRef, value: SetMeta) {
    await writeAtomic(this.metaPath(ref), toJson(value));
  }

  /** Reserves a free set folder and fills it through a temporary one, so a failure leaves nothing behind. */
  private async build(ref: SetRef, meta: SetMeta, fill: (dir: string) => Promise<void>): Promise<MockupSet> {
    checkNewId(ref.set, "set");
    await this.project(ref.project);
    return this.locked(async () => {
      const final = this.setDir(ref);
      if (await exists(final)) throw conflictError(`Mockup set "${refKey(ref)}" already exists`, ["Choose another id, or continue in it with `mockups use`."]);
      const tmp = join(this.projectDir(ref.project), `.tmp-${randomToken(6)}`);
      try {
        await fill(tmp);
        await writeAtomic(join(tmp, ".mockups", "set.json"), toJson(meta));
        await move(tmp, final);
      } catch (err) {
        await rm(tmp, { recursive: true, force: true });
        throw err;
      }
      return new MockupSet(final);
    });
  }

  createSet(ref: SetRef, input: NewSet): Promise<MockupSet> {
    return this.build(ref, { schema: 1, createdAt: new Date().toISOString() }, async (dir) => void (await init(dir, input)));
  }

  /** Copies a mockups folder (from a repo or the old per-worktree layout) into the library. */
  async importSet(source: string, ref: SetRef, name?: string): Promise<MockupSet> {
    const from = new MockupSet(resolve(source));
    if (!(await exists(from.manifestPath))) throw notFoundError(`No mockups.json in ${from.dir}`);
    await from.loadManifest();
    const set = await this.build(ref, { schema: 1, createdAt: new Date().toISOString(), importedFrom: from.dir }, (dir) => copyPortable(from.dir, dir));
    if (name) await updateManifest(set, { name });
    return set;
  }

  /** Writes a copy of the set to `dest`, replacing an earlier export only with `force`. */
  async exportSet(ref: SetRef, dest: string, force: boolean): Promise<string> {
    const set = await this.open(ref);
    const target = resolve(dest);
    if (isInside(this.home, target)) throw usageError("Export to a folder outside the library");
    const occupied = (await exists(target)) && (await readdir(target)).length > 0;
    if (occupied && !(await exists(join(target, "mockups.json")))) throw conflictError(`${target} is not empty and isn't a mockups folder`);
    if (occupied && !force) throw conflictError(`${target} already has mockups`, ["Pass --force to replace them with the library's version."]);
    await mkdir(dirname(target), { recursive: true });
    const tmp = join(dirname(target), `.mockups-export-${randomToken(6)}`);
    try {
      await copyPortable(set.dir, tmp);
      await writeAtomic(join(tmp, ".gitignore"), EXPORT_GITIGNORE);
      await rm(target, { recursive: true, force: true });
      await move(tmp, target);
    } catch (err) {
      await rm(tmp, { recursive: true, force: true });
      throw err;
    }
    return target;
  }

  async setArchived(ref: SetRef, archived: boolean): Promise<void> {
    await this.open(ref);
    await this.locked(async () => {
      const { archivedAt: _old, ...meta } = await this.meta(ref);
      await this.writeMeta(ref, archived ? { ...meta, archivedAt: new Date().toISOString() } : meta);
    });
  }

  // Trash -------------------------------------------------------------------

  async trashSet(ref: SetRef): Promise<TrashEntry> {
    const set = await this.open(ref);
    const project = await this.project(ref.project);
    const name = await set.loadManifest().then((m) => m.value.name, () => ref.set);
    return this.locked(async () => {
      const deletedAt = new Date().toISOString();
      const id = `${deletedAt.slice(0, 10)}-${ref.project}-${ref.set}-${randomToken(3)}`;
      const entry: TrashEntry = { schema: 1, id, project: ref.project, projectName: project.name, set: ref.set, name, deletedAt };
      await writeAtomic(join(this.trashDir, id, "entry.json"), toJson(entry));
      // With the set's own lock, so nothing is being written into it. The lock moves along, and must not stay in the trash.
      await withSetLock(set, async () => {
        await move(this.setDir(ref), join(this.trashDir, id, "set"));
        await rm(join(this.trashDir, id, "set", ".mockups", "write.lock"), { force: true });
      });
      return entry;
    });
  }

  async trash(): Promise<TrashEntry[]> {
    if (!(await exists(this.trashDir))) return [];
    const out: TrashEntry[] = [];
    for (const name of await readdir(this.trashDir)) {
      const path = join(this.trashDir, name, "entry.json");
      if (await exists(path)) out.push((await readJson(path, trashEntry, `trash/${name}`)).value);
    }
    return out.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
  }

  private async trashed(id: string): Promise<TrashEntry> {
    const entry = (await this.trash()).find((e) => e.id === id);
    if (!entry) throw notFoundError(`"${id}" is not in the trash`, ["Run `mockups trash` to see what is."]);
    return entry;
  }

  async restore(id: string): Promise<SetRef> {
    const entry = await this.trashed(id);
    const ref = { project: entry.project, set: entry.set };
    await this.project(entry.project);
    await this.locked(async () => {
      if (await exists(this.setDir(ref))) throw conflictError(`"${refKey(ref)}" exists again, so the trashed one can't take its place`);
      await move(join(this.trashDir, id, "set"), this.setDir(ref));
      await rm(join(this.trashDir, id), { recursive: true, force: true });
    });
    return ref;
  }

  /** Deletes a trashed set for good. */
  async purge(id: string): Promise<void> {
    const entry = await this.trashed(id);
    await this.locked(() => rm(join(this.trashDir, entry.id), { recursive: true, force: true }));
  }
}

const EXPORT_GITIGNORE = `# mockups runtime state; snapshots and the images in feedback are committed
.mockups/*
!.mockups/snapshots/
!.mockups/images/
`;

/** Copies a set without tool state: of `.mockups/`, only the snapshots and the images in feedback travel. */
async function copyPortable(from: string, to: string) {
  await cp(from, to, {
    recursive: true,
    filter: async (src) => {
      const rel = src.slice(from.length).split(sep).filter(Boolean);
      if (rel[0] === ".mockups" && rel[1] === "images") return rel.length === 2 ? (await lstat(src)).isDirectory() : rel.length === 3 && IMAGE_NAME.test(rel[2]!) && (await lstat(src)).isFile();
      if (rel[0] === ".mockups") return rel.length === 1 || (rel[1] === "snapshots" && !rel.some((p) => p.startsWith(".tmp-")));
      return rel[0] !== ".gitignore";
    },
  });
}
