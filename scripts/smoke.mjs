/**
 * `npm run smoke`: installs `mockups.tgz` like a user would, in a temporary folder with a library of its own, and goes
 * through a round: create, present, open the pages, delete, stop. Works on every system. `--port <n>` picks the port.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { port: { type: "string", default: "4950" } } });
const port = Number(values.port);
const dir = mkdtempSync(join(tmpdir(), "mockups-smoke-"));
const home = join(dir, "home");
const env = { ...process.env, MOCKUPS_HOME: home, MOCKUPS_NOTIFY: "0" };
const shell = process.platform === "win32"; // npm is a script there.
const command = join(dir, "node_modules", "@dauwt", "mockups", "dist", "cli", "index.js");
const mockups = (...args) => execFileSync(process.execPath, [command, ...args], { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
const open = (at, path, host) =>
  new Promise((done, fail) => {
    get({ host: "127.0.0.1", port: at, path, headers: { Host: host } }, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (text) => (body += text)).on("end", () => done({ status: res.statusCode, body }));
    }).on("error", fail);
  });

const tarball = resolve("mockups.tgz");
let failed = true;
try {
  mkdirSync(join(home, "state"), { recursive: true });
  writeFileSync(join(home, "state", "settings.json"), JSON.stringify({ port, lan: false, notifications: false }));
  writeFileSync(join(dir, "package.json"), '{"private":true}');
  writeFileSync(join(dir, "a.html"), "<!doctype html><title>A</title><h1>Hello</h1>");
  execFileSync("npm", ["install", "--no-audit", "--no-fund", shell ? `"${tarball}"` : tarball], { cwd: dir, stdio: "inherit", shell });

  mockups("start");
  mockups("project", "create", "shop", "--name", "Shop");
  mockups("new", "web", "--project", "shop", "--name", "Web", "--device", "iphone-17:portrait");
  mockups("page", "add", "home", "--title", "Home", "--phase", "pages");
  mockups("round", "add", "home/r1", "--title", "One", "--kind", "divergent");
  mockups("add", "home/r1/a", "--file", "a.html", "--label", "A", "--lead", "First");
  mockups("validate", "home/r1");
  mockups("present", "home/r1");

  for (const path of ["/", "/shop/web", "/shop/web/home/r1"]) assert.equal((await open(port, path, `localhost:${port}`)).status, 200, path);
  const frozen = await open(port + 1, "/s/shop/web/v/home/r1/1/pages/home/r1/a.html", `shop--web.localhost:${port + 1}`);
  assert.match(frozen.body, /Hello/);
  assert.match(mockups("logs", "--lines", "5"), /mockups is running/);

  mockups("delete", "shop/web");
  assert.match(mockups("trash"), /shop-web/);
  failed = false;
} finally {
  try {
    mockups("stop", "--force");
  } catch {
    // It never started.
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
if (!failed) console.log("The package installs and works.");
