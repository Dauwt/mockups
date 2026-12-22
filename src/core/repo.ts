/** Recognizes the codebase a command runs in, so every worktree maps to one project. */
import { execFile } from "node:child_process";
import { basename, dirname, resolve } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface Workspace {
  cwd: string;
  /** Worktree root, or the working directory outside git. */
  root: string;
  /** Identities of the codebase, most portable first. */
  repos: string[];
  /** A readable default project name. */
  name: string;
  branch: string | null;
}

/** `git@github.com:Acme/Shop.git` and `https://github.com/acme/shop` give the same identity. */
export function normalizeRemote(url: string): string | null {
  const text = url.trim();
  const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/\/)(.+)$/.exec(text);
  let host: string;
  let path: string;
  if (scp && !text.includes("://")) [host, path] = [scp[1]!, scp[2]!];
  else {
    try {
      const parsed = new URL(text);
      if (!parsed.hostname) return null;
      [host, path] = [parsed.hostname, parsed.pathname];
    } catch {
      return null;
    }
  }
  const clean = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  return clean ? `git:${host}/${clean}`.toLowerCase() : null;
}

async function git(cwd: string, ...args: string[]): Promise<string | null> {
  try {
    return (await run("git", ["-C", cwd, ...args], { timeout: 5000, windowsHide: true })).stdout.trim() || null;
  } catch {
    return null;
  }
}

export async function detectWorkspace(start: string): Promise<Workspace> {
  const cwd = resolve(start);
  const [paths, remote, branch] = await Promise.all([
    git(cwd, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"),
    git(cwd, "remote", "get-url", "origin"),
    git(cwd, "branch", "--show-current"),
  ]);
  const [root, common] = paths?.split("\n") ?? [];
  if (!root || !common) return { cwd, root: cwd, repos: [`path:${cwd}`], name: basename(cwd) || "Project", branch: null };
  const identity = remote ? normalizeRemote(remote) : null;
  const mainRoot = basename(common) === ".git" ? dirname(common) : common;
  const remoteName = remote?.replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).pop();
  return { cwd, root, repos: [...(identity ? [identity] : []), `path:${common}`], name: remoteName || basename(mainRoot), branch };
}
