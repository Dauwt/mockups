/**
 * `npm run pack`: makes `mockups.tgz`, the built package a release carries, from the last commit. It is built in a
 * temporary folder, because the build stores the path it was made in.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const shell = process.platform === "win32"; // npm is a script there.
const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), "mockups-pack-"));
const run = (command, args, cwd = dir) => execFileSync(command, args, { cwd, stdio: "inherit", shell: shell && command === "npm" });
try {
  run("git", ["clone", "--quiet", "--depth", "1", pathToFileURL(root).href, "."]);
  run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
  run("npm", ["run", "build"]);
  run("npm", ["pack", "--ignore-scripts", "--silent"]);
  copyFileSync(join(dir, readdirSync(dir).find((f) => f.endsWith(".tgz"))), join(root, "mockups.tgz"));
  console.log("Made mockups.tgz");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
