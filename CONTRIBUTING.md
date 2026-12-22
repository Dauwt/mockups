# Contributing

Thank you for helping. Issues and pull requests are open to everyone. Only the maintainer merges, and it can take a few
days before you get an answer.

## Before you write code

- **A bug:** open an issue with what you did and what happened. A small fix can go straight to a pull request.
- **A feature, or a change to how something looks or works:** open an issue first. `docs/DECISIONS.md` records why
  things are as they are, and it saves you work to know before you start.
- **A new device:** add a JSON file to `devices/`. List the pages its numbers come from in `sources`.
- **A security problem:** don't open an issue. See [SECURITY.md](SECURITY.md).

## Set up

You need Node 22.18 or newer and git, on Linux, macOS or Windows.

```sh
git clone https://github.com/<you>/mockups     # your fork
cd mockups
npm install                                    # also builds
npm run dev                                    # http://localhost:4800, with hot reload
```

`npm run dev` has its own library and port, so it never touches your real designs. It prints how to use the command on it.
Tests that need a browser skip themselves until you run `npx playwright-core install chromium`.

## Where things are

```
src/core/     The rules: schemas, library, sets, rounds, feedback, links. No HTTP, no UI
src/server/   The app: operations (rpc.ts), live state (hub.ts), both origins (http.ts)
src/cli/      The `mockups` command, a client of the app
web/          The Next.js UI
devices/      The built-in devices, one JSON file each
skills/       The skill that teaches agents the workflow
```

A new feature is usually a function in `core`, an operation in `server/rpc.ts`, and then a command, a screen or both.
[docs/CONTRACT.md](docs/CONTRACT.md) defines how everything behaves: change it first, then the code.
[AGENTS.md](AGENTS.md) has the rules in full, and coding agents should read it before anything else.

## Before you open a pull request

GitHub runs these on Linux, macOS and Windows, but it is faster to run them yourself first:

```sh
npm run typecheck
npm test
npm run build
```

- Keep it to one subject, and say what changes for the person using it.
- Add a test for behaviour you add or fix. Update `docs/CONTRACT.md` when behaviour changes.
- For anything visible, add screenshots in dark and light, and read `design/mockups/SPEC.md` first.
- It has to work on Linux, macOS and Windows. Use `node:path` for files, `/` in anything stored or linked, and no shell
  commands. Say which systems you tried.
- Ask before you add a dependency.
- Never commit real designs, screenshots of private work, tokens or paths from your computer.

Code written with an AI agent is welcome. You are responsible for it: read it, run it, and be able to explain it.

By contributing you agree that your work is published under the [MIT licence](LICENSE).
