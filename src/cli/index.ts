#!/usr/bin/env node
/** The `mockups` command (CONTRACT.md §9). */
import { EXIT, MockupsError, usageError } from "../core/errors.ts";
import { VERSION } from "../server/config.ts";
import { isJson, log, out } from "./args.ts";
import { a11yCommands } from "./commands-a11y.ts";
import { appCommands } from "./commands-app.ts";
import { designCommands } from "./commands-design.ts";
import { libraryCommands } from "./commands-library.ts";
import { visualCommands } from "./commands-visual.ts";

export type Commands = Record<string, (args: string[]) => Promise<number | void>>;

const HELP = `mockups ${VERSION}: the home of your design mockups, made for AI agents

Usage: mockups <command> [options]
Every command accepts --json and --set <project>/<set> (or MOCKUPS_SET). Without it, commands use the set
chosen with \`use\` in this worktree, or the project's only set. The app starts when a command needs it.

App
  start | restart [--port <n>] [--lan | --no-lan]       settings are remembered
  stop [--force]          status          logs [--follow] [--lines <n>]
  setup [--no-service]                                  install Chromium, start the app at login
  service install | uninstall | status                  start the app at login

Projects and sets
  list [--all] [--archived]                             this repo's sets, or everything
  new [<set>] --name <n> [--description <d>] [--language <l>] [--device <id>:<orientation>]...
      [--display <browser|app>] [--project <id>]
  use [<project>/<set>]                                 choose the set for this worktree, or show it
  context [<set>]                                       all you need to continue: pages, decisions, next steps
  inbox [--all]                                         feedback not acted on yet, and what waits for the user
  set [<set>] [--name <n>] [--description <d>] [--language <l>] [--device <id>:<o>]...
      [--display <browser|app>]                         in a browser tab (default), or full screen as an app
      [--skip-a11y <check|none>]...                     checks that \`a11y\` leaves out for this set
  archive | unarchive [<set>]     delete <project>/<set>     trash     restore <id>
  import <folder> [--set <id>] [--name <n>] [--project <id>]
  export [<folder>] [--force]                           copy the set into the repo (design/mockups/<set>)
  project create <id> --name <n> | rename <id> --name <n> | link <id>

Authoring
  path [<target>]                                       where the files are
  put <file-or-folder> <destination>                    copy files in, e.g. to shared/tokens.css
  page add <page> --title <t> --phase <language|pages> [--summary <s>]
  page status <page> <exploring|converging|implemented>
  round add <page>/<round> --title <t> --kind <divergent|converged> [--brief-file <md>] [--questions-file <json>]
  round edit <page>/<round> [--title <t>] [--brief-file <md>] [--questions-file <json>]
  add <page>/<round>/<variation> --file <html> --label <l> --lead <text>
      [--reference <r>] [--test <t>]... [--invented <text>] [--state <id>=<query>]...
  validate [<target>] [--browser [--display <browser|app>]]
  device list | show <id> | add --file <spec.json>
  device add <id> --from <existing-id> --value <path>=<value>... --source <url>...

Review
  present <page>/<round>                                freeze a version and notify the user
  wait <page>/<round> [--version <n>] [--after-revision <r>] [--timeout <min>] [--sheet]
  feedback <page>/<round> [--version <n>] [--sheet]     both print the user's answers, with the path of every
                                                        image next to the answer it belongs to, and every comment
                                                        with its element, state, device and file; --sheet also
                                                        draws the comments on the mockups, in one image
  log <page>/<round> --version <n> <text>
  approve <page> --round <r> --variation <v> --version <n> [--state <s>] [--by user|agent]
  url | open [<target>] [--version <n>] [--state <id>] [--theme <t>] [--device <id>:<o>]...
  url | open <page>/<round> --comment <n> [--version <n>]   where the user pinned a comment
  open --home

See it (choose what you need: one screen, several, a detail or a whole page)
  shoot <target>... [--sheet]                           one file per render; --sheet puts them side by side in one
                                                        captioned image, sized for vision models
        [--state <id>]... [--device <id>:<o>]... [--theme <t>]... [--variation <id>]... [--version <n|live>]...
        [--element <css> | --clip <x,y,w,h> | --full-page]      a close look, or the whole page
        [--display <browser|app>] [--chrome] [--size <small|standard|large|WxH>] [--columns <n>] [--scale <n>]
        [--min-scale <n>] [--no-labels] [--out <dir>]
      mockups shoot dashboard/r2 --sheet --state empty --theme light --theme dark
  shoot --url <address> [--sheet]                       your build, on the same devices. {theme} and {device} in the
        [--wait-for <css>] [--storage-state <file>]             address are filled in; also signed-in pages
      mockups shoot --url http://localhost:3000/ --sheet --device iphone-17:portrait --device ipad-10:landscape
  diff <page>/<round>[/<variation>] [--from <n|live>] [--to <n|live>]     what changed, in words and one image
        [--state <id>]... [--device …]... [--theme <t>]... [--ignore <css>]... [--tolerance <px>] [--all-views]
      mockups diff dashboard/r2 --from 1 --to 2         (default: the latest version → the live files)
  diff <page>/<round>/<variation> <page>/<round>/<variation>              two variations
  check <page>[/<round>/<variation>] --url <address>    is the build like the approved mockup? What differs, by element
        [--map <state>=<address>]... [--state <id>]... [--device …]... [--theme <t>]... [--version <n>]
        [--wait-for <css>] [--storage-state <file>] [--ignore <css>]... [--tolerance <px>] [--image <file>]
      mockups check dashboard --url http://localhost:3000/ --map empty=/?demo=empty
  a11y <target> | --url <address>                       advice: what a person with a disability would run into, with
        [--only <check>]... [--skip <check>]...                 numbers, a fix and one image. It never fails a page
        [--colour] [--state <id>]... [--device …]... [--theme <t>]... [--version <n>]
        checks: contrast, targets, names, text (cut off, also at 200%), keyboard. --colour adds colour blindness
      mockups a11y dashboard/r2 --skip targets
  feedback <page>/<round> --sheet                       the user's comments, drawn where they put them (see Review)

Exit codes: 0 ok, 1 usage, 2 validation, 3 timeout, 4 not found / never presented, 5 conflict.
`;

const commands: Commands = { ...appCommands, ...libraryCommands, ...designCommands, ...visualCommands, ...a11yCommands };

async function main() {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || name === "help" || rest.includes("--help") || rest.includes("-h") || name === "--help" || name === "-h") return out(HELP);
  if (name === "--version" || name === "-v") return out(VERSION);
  if (!Object.hasOwn(commands, name)) throw usageError(`Unknown command "${name}"`, ["Run `mockups help`."]);
  const code = await commands[name]!(rest);
  if (code) process.exitCode = code;
}

main().catch((err: unknown) => {
  if (err instanceof MockupsError) {
    if (isJson()) out(JSON.stringify({ error: err.message, details: err.details, code: err.code }, null, 2));
    else log([`mockups: ${err.message}`, ...err.details.map((d) => `  ${d}`)].join("\n"));
    process.exit(err.code);
  }
  const e = err as { code?: string; message?: string; stack?: string };
  log(e.code?.startsWith("ERR_PARSE_ARGS") ? `mockups: ${e.message}` : `mockups: unexpected error\n${e.stack ?? String(err)}`);
  process.exit(EXIT.usage);
});
