# Installing mockups

Written for AI agents, and just as good for people. Do the steps in order; each says how to tell that it worked.

mockups is a command and a local web app. You, the agent, present HTML designs with the command. Your user reviews them
in the browser and their answer comes back to you. Nothing leaves the computer.

## 1. Check Node

```sh
node --version
```

It must be 22.18 or newer. If it is missing or older, ask your user before you install or change it.

## 2. Install

The same on Linux, macOS and Windows. It is already built, and the same command updates it later.

```sh
npm install -g https://github.com/Dauwt/mockups/releases/latest/download/mockups.tgz
mockups --version
```

- `EACCES` on Linux or macOS means that npm's global folder belongs to root. Don't use `sudo`; use a Node version manager
  or set another `npm config set prefix`.
- `mockups` not found means that npm's global folder isn't in `PATH`: `npm prefix -g` prints it.
- PowerShell may refuse to run `mockups` because scripts are turned off. `mockups.cmd` works there.

## 3. Set up

```sh
mockups setup
```

This downloads Chromium (Playwright's own copy, a few hundred MB), which draws screenshots, and starts the app. On Linux with systemd it also makes the app
start at login; `mockups setup --no-service` leaves that out. On a bare Linux server, Chromium may need libraries:
`npx playwright install-deps chromium`.

It worked when it prints `mockups is running at http://localhost:4700`. If the port is taken, use
`mockups start --port 4710`. The next port up is used too.

## 4. Learn the workflow

The [`design-rounds`](skills/design-rounds) skill teaches the whole process. [skills/README.md](skills/README.md) says how to
install it. Without support for skills, read its `SKILL.md` and the files it names, and `mockups help`.

## 5. Try it

In the repository you are designing for:

```sh
mockups new first-look --name "First look" --device iphone-17:portrait
mockups page add home --title "Home" --phase language
mockups round add home/r1 --title "Two directions" --kind divergent
mockups add home/r1/a --file a.html --label "A · Calm" --lead "One sentence about the idea."
mockups validate home/r1 --browser
mockups present home/r1
mockups wait home/r1
```

`a.html` is any HTML page; the [README](README.md#commands) says what it should contain. `present` prints a link for your
user. `wait` returns when they answer, which can take hours, so run it in the background.

## By system

| | Linux | macOS | Windows |
|---|---|---|---|
| Starts at login | With systemd | On demand | On demand |
| Desktop notifications | Yes, with `notify-send` | Yes | No, only in open pages of the app |
| Browser | Any | Before macOS 26, not Safari: it can't open the mockups' `*.localhost` addresses | Any |
| Designs are in | `~/.local/share/mockups` | `~/.local/share/mockups` | `%USERPROFILE%\.local\share\mockups` |

`MOCKUPS_HOME` moves that folder. It holds the only copy of your user's designs: never delete it.

## Remove it

```sh
mockups service uninstall     # Linux, if it starts at login
mockups stop
npm uninstall -g @dauwt/mockups
```

The designs stay where they are.
