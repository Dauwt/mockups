/**
 * `npm run dev`: the app from source with hot reload, on its own library and
 * port so it never touches the real one. MOCKUPS_HOME overrides the library.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const home = process.env.MOCKUPS_HOME ?? join(homedir(), ".local", "share", "mockups-dev-library");
const settings = join(home, "state", "settings.json");
if (!existsSync(settings)) {
  await mkdir(join(home, "state"), { recursive: true });
  await writeFile(settings, `${JSON.stringify({ port: 4800, lan: false, notifications: false }, null, 2)}\n`);
}
const setHome = process.platform === "win32" ? `$env:MOCKUPS_HOME="${home}";` : `MOCKUPS_HOME="${home}"`;
console.log(`Library: ${home}\nUse the CLI on it with: ${setHome} node src/cli/index.ts …`);
const child = spawn(process.execPath, ["--watch-path=src", "--watch-path=devices", "src/cli/index.ts", "serve", "--dev"], { stdio: "inherit", env: { ...process.env, MOCKUPS_HOME: home } });
child.on("exit", (code) => process.exit(code ?? 0));
