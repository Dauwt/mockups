# mockups — Agent Guide

mockups is the home of the user's design work: one local app where AI agents
present HTML mockups, framed on realistic devices, and the user reviews them
round by round, for every project on the computer. Agents work through the
`mockups` CLI; the user works in the browser. It is agent-first, and it has to
be a good tool for both.

"The user" is the person whose computer you are on. If you were asked to install or use
mockups, not to change it, read [INSTALL.md](INSTALL.md) instead.

Read this file fully. It is the operating manual, not the reference — load the
deeper sources only when the task reaches them:

| Source | Load when |
|---|---|
| `docs/CONTRACT.md` | **Before changing behaviour** — file formats, CLI, operations, links, security, what each screen does |
| `docs/DECISIONS.md` | You are about to question or reverse how something works |
| `design/mockups/SPEC.md` | **Before any user-facing change** — the approved look, K · Estúdio |
| `web/AGENTS.md` | You are touching `web/` |
| `CONTRIBUTING.md` | You are preparing a pull request from a fork |
| `README.md` | You need the user's view: install, a round end to end |

---

## 1. The stack

- **Language** — TypeScript everywhere, ESM, Node 22.18+. Node runs `src/`
  directly by stripping types, so only erasable syntax: no enums, namespaces or
  parameter properties. Relative imports in `src/` end in `.ts`.
- **App** — one Node process: a typed API, a Next.js 16 UI (App Router, React 19)
  and a second, read-only origin for mockup files.
- **Storage** — plain files, validated with Zod. No database.
- **Screenshots** — Playwright, run by the CLI.

```
src/core/     The rules — schemas, library, sets, rounds, feedback, links. No HTTP, no UI
src/server/   The app — operations (rpc.ts), live state (hub.ts), both origins (http.ts)
src/cli/      The `mockups` command, a client of the app
web/          The Next.js UI
devices/      Built-in device catalogue, one JSON file each
test/         node --test
skills/       The design-rounds skill, which teaches agents the workflow
design/       The approved look of the UI itself (SPEC.md), and the logo
```

The hierarchy is **project → mockup set → page → round → variation → state**.
Use these words, in code and in copy; `docs/CONTRACT.md` §1 defines them.

---

## 2. Where you are

Up to three things are called "mockups" on a computer, and they are not
interchangeable:

| Place | Role |
|---|---|
| This clone, or a worktree of it | Development. The only place to edit |
| `~/.local/share/mockups-src` | The maintainer's installed copy; others have the package in npm's global folder. The user's app and the global `mockups` command run from here |
| `~/.local/share/mockups` | The user's library: real mockups and feedback, and **the only copy of them** |

**Never develop or test against the user's library.** Everything you run while
working on this repository gets its own `MOCKUPS_HOME`. Never edit the installed
copy; it only changes through a release (§5).

The global `mockups` command always acts on the real app. Use it to *present*
mockups to the user, never to try out a change.

### Running dev

```bash
npm install
npm run dev        # From source with hot reload, at http://localhost:4800
```

It uses its own library, `~/.local/share/mockups-dev-library`. Run your version
of the CLI against it:

```bash
export MOCKUPS_HOME=~/.local/share/mockups-dev-library
node src/cli/index.ts list
```

- UI changes hot-reload; changes in `src/` and `devices/` restart the process.
- For realistic content, copy a real set in with `import <folder>`. It copies and
  leaves the source untouched.
- The dev port is fixed. If another agent already holds it, use another
  `MOCKUPS_HOME` whose `state/settings.json` sets a different `port`. The next port
  up is used too.
- `npm run dev` is for working. What the owner will open is a built copy on the dev library: `npm run build`, then
  `node dist/cli/index.js serve`. Check it in Playwright's `firefox` and `chromium` first.
- Stop only processes you started, by PID. Never `pkill node` or by name: it takes the user's app with it.
- Set `MOCKUPS_NOTIFY=0` when presenting rounds in scripts, or the user gets a
  desktop notification for each one.

---

## 3. How it is built

**A feature goes through the layers in order:** a function in `src/core/`, an
operation in `src/server/rpc.ts`, then a command, a screen, or both. The CLI and
the UI call the same operations. Logic that lives only in one of them is in the
wrong place.

- **Contract first.** Change `docs/CONTRACT.md`, then the code. Agents write files
  and scripts against it.
- **Files are the source of truth.** Whatever the app keeps in memory must be
  rebuildable from them.
- **Old files must keep loading.** The user's sets and their frozen versions were
  written by earlier releases, and the schemas are strict. New fields are optional;
  anything else needs a migration.
- **A presented version never changes.** Snapshots are what the user reviewed.
- **Every write** takes the lock and replaces the file atomically. Use the helpers
  in `src/core/fsutil.ts`; do not write set files any other way.
- **Every link** is built in `src/core/urls.ts`. That file also runs in the browser:
  no Node imports.
- **New operations declare their access** in `rpc.ts`: `read`, `write`, or `local`
  when they take a path on this computer.

### Security

The app serves files and accepts writes, and mockups are untrusted pages.
`docs/CONTRACT.md` §12 lists the protections: separate origins, host and origin
checks, the token, path checks. Never loosen one to make something work; if a
change needs that, stop and ask.

### The CLI is an interface for agents

- Every command supports `--json`, prints results to stdout and everything else to
  stderr, and uses the documented exit codes.
- An error says what to do next, with the command to run when there is one.
- `mockups wait` must survive a restart of the app. Agents sit in it for hours.
- Changing a command changes every agent's workflow: update the help text, the
  contract and the `design-rounds` skill together (§5).

---

## 4. Delivering work

**Branch.** Start a new task on a descriptive feature branch, not on `main`. If
you are already on one, the request is follow-up work on it. Merge and push to
`main` only when the user says so. Only the maintainer can; everyone else opens a
pull request from a fork.

Never discard, overwrite or sweep up pre-existing unrelated changes. If a clean
branch is not possible without touching them, stop and ask.

**Commit message.** `<type>: <subject>`, with a scope when it helps
(`feat(cli): …`). List the changes in the body when there are several.

**Verification, proportionate to the change.**

```bash
npm run typecheck    # always
npm test             # anything in src/
npm run build        # before a merge
```

All of it takes seconds. For a change the user will see, or one to the review
loop, also go through it in the dev app: create a set, present, answer in the
browser, and read the feedback back with `wait`.

**Every system.** It has to work on Linux, macOS and Windows: `node:path` for files,
`/` in everything that is stored or linked, `move()` instead of `rename()`, no shell
and no commands a system may lack. CI runs the tests and the packaged app on all
three; `npm run pack` and `npm run smoke` do the second part here.

**Docs.** A change to behaviour updates `docs/CONTRACT.md`. A real decision, with
its reason, gets a row in `docs/DECISIONS.md`; replaced decisions stay and say what
replaced them.

**Never commit:** `dist/`, `web/.next/`, `*.log`, or mockups from the user's other
projects. They are private.

---

## 5. Releasing (maintainer only)

A release reaches the user's live app and every agent that uses it, so do it only
when the user asks. With `main` pushed, publish the package
others install, then update the installed copy:

```bash
npm run pack     # mockups.tgz, from the last commit
npm run smoke    # installs it in a temporary folder and goes through a round
gh release create v<version> mockups.tgz --title v<version> --notes "<what changed for users>"

cd ~/.local/share/mockups-src
git pull --ff-only && npm ci     # npm ci also builds
mockups restart
mockups status
```

- Open pages reload by themselves and waiting agents keep waiting.
- Bump `version` in `package.json` when commands, files or operations change.
- The launcher and the login service both point to one Node version. If `mockups`
  is not found after a Node update, run
  `npm install -g ~/.local/share/mockups-src`, check where
  the `mockups` launcher points, then run `mockups service install`.

**The skill.** `skills/design-rounds` teaches agents this workflow. Change it here,
together with the command it describes, then copy the folder as it is to the
`Dauwt/skills` repository. The maintainer's agents read that copy live, from
`~/Projects/skills`, so it gets there after the version it describes is installed.
Keep it short: `mockups help` explains the commands, and a fact is said once.

---

## 6. Design work

The UI has a defined look, K · Estúdio (second edition, `design/mockups/SPEC.md`).
Extend it; do not propose a new identity.

- **Do not use the generic `frontend-design` skill here**, for the same reason.
- To explore a new screen or a larger visual change, use `design-rounds` and
  present it in the app itself, in the set `mockups/viewer`.
- A new *token* — a colour, a radius, a font — is a design change. Propose it;
  never add one quietly.
- Interface strings are in English. Mockups are in whatever language their project
  uses.

---

## 7. Standing rules

1. **Always communicate in English**, regardless of the language of the request or
   of the mockups on screen.
2. **The library is irreplaceable.** Never delete, move or rewrite anything in
   `~/.local/share/mockups` unless the user asked for exactly that.
3. **The app is shared.** Do not stop the user's app, and restart it only for a
   release; other agents may be waiting in it.
4. **Fast is a feature.** The app and the CLI answer instantly today. A change that
   makes either noticeably slower is a regression.
5. **Keep it small.** Prefer the platform and what is already here over a new
   dependency.
