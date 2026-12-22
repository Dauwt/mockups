<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/logo/lockup-on-dark.svg">
    <img src="design/logo/lockup-on-light.svg" alt="mockups" width="260">
  </picture>
</p>

<p align="center">
  <b>Your AI agent designs. You point at what you'd change.</b><br>
  A local app for reviewing HTML mockups on realistic devices, round by round, until one is right.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#how-a-round-works">How a round works</a> ·
  <a href="#features">Features</a> ·
  <a href="#commands">Commands</a> ·
  <a href="docs/CONTRACT.md">Reference</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

![One round in mockups: four designs for a sea-swimming app (a photograph, a travel poster, an instrument panel and a bag to pack), each on an iPhone and an iPad, with the review panel on the right](docs/images/round.webp)

## Why

An agent can draw four versions of a screen in minutes. Telling it what you think is the slow part. You open loose HTML
files in browser tabs, resize the window to guess at a phone, and type "the yellow thing on the right, in the second
one" into a chat. A week later nobody remembers which version you liked, or why.

mockups gives that work one place. The agent presents its designs, you review them side by side, and your answer goes
back with the exact element, device and file you meant.

| | Files and chat | With mockups |
|---|---|---|
| **Seeing it** | A browser window you resize | Phones, tablets and laptops with their real screen sizes, in light and dark |
| **Choosing** | One idea at a time | Several ideas on one canvas |
| **Saying what to change** | A paragraph that describes where to look | A comment pinned to the element |
| **Going back** | Files get overwritten | Every version you were shown is frozen |
| **Building it** | "Make it look like the mockup" | `mockups check` lists how the build differs from what you approved |

## How a round works

You ask your agent for a design in your own words. It does the rest through the `mockups` command, and you only need the
browser. The pictures here are one real round, for a made-up app that tells sea swimmers when to go.

### 1. The agent presents a few directions

They arrive together, with a short brief and the questions the agent needs answered, and you get a desktop notification on Linux and macOS.
The picture at the top is this step: a photograph, a poster, an instrument and a packed bag, all answering the same
question.

### 2. You point at what you'd change

Press <kbd>C</kbd> and click anything. The comment sticks to that element and shows up on every device that has it. Add
a Like, Mixed or No to each design, say what you'd keep, and send.

![Commenting on a heading: the element is outlined on both the iPhone and the iPad, and the comment says "Say when, like B does: 12:40 to 14:50"](docs/images/comment.webp)

### 3. The agent gets something it can act on

It was waiting in `mockups wait`, which now returns your answer. This is part of what it printed for the comment above:

```md
### #2

Say when, like B does: 12:40 to 14:50.

- Variation: A · Open water (a-photograph)
- State: Calm day (calm)
- Shown on: ipad-air-11:landscape, in a browser, 1180 × 738, light theme
- Element: `#h`
- File: …/pages/language/r1/a-photograph.html:16
```

It can ask to see the comments drawn on the design, too:

<img src="docs/images/agent-view.webp" alt="The image the agent receives: the mockup with both comments numbered and outlined" width="560">

### 4. The next round answers you

Compare any two versions side by side. Here the heading now says when to swim, and the tide is
a curve with the good hours marked. When it's right, approve it. That version is what gets built.

![Comparing the first design with the refined one, side by side on an iPhone](docs/images/compare.webp)

## Features

**For you**

- **30 devices.** Recent iPhones, iPads, Pixels, Galaxys and laptops, with their notches, safe areas and browser bars. You
  can add your own.
- **A canvas.** Drag, pinch and zoom from 5% to 400%. Click a mockup to use it like the real page.
- **States.** Switch between an empty, a full or a broken version of the same screen without hunting for a file.
- **Images in feedback.** Paste a screenshot into any answer.
- **A memory.** The decision log keeps what you said about each version and what the agent decided from it.
- **Your phone.** Turn on `--lan`, scan a QR code and hold the design in your hand.
- **Keyboard first.** <kbd>←</kbd> <kbd>→</kbd> for designs, <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> for verdicts,
  <kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>K</kbd> to find anything.

**For your agent**

- **Renders what it needs.** `shoot` captures one device or all of them, one state or every combination, the full page or
  a single element. Each render is its own file, or they go side by side in one captioned image. The agent picks.
- **Differences in words.** `diff` says what changed between two versions. `check` compares your running app with the
  approved mockup.
- **Accessibility advice.** `a11y` finds low contrast, small touch targets, cut-off text and keyboard traps.
- **Made for scripts.** Every command takes `--json` and has fixed exit codes, and `wait` survives a restart of the app.

### Every project in one place

The home page shows what waits for you, what the agents are working on and what you've approved, for every project on the
computer.

![The home page: two reviews waiting, and two projects in progress with pictures of their pages](docs/images/home.webp)

Everything is plain files in `~/.local/share/mockups/`. There is no account, no tracking and no database, and deleting a git worktree
doesn't touch your designs. `mockups export` copies a set into a repo when you want to commit it.

## Install

**With an agent.** Paste this into Claude Code, Codex or whichever agent you use:

> Read https://github.com/Dauwt/mockups/blob/main/INSTALL.md and set up mockups on this computer.

**By hand.** You need Node 22.18 or newer, on Linux, macOS or Windows:

```sh
npm install -g https://github.com/Dauwt/mockups/releases/latest/download/mockups.tgz
mockups setup                 # downloads Chromium for screenshots, and starts the app
```

The app is at **http://localhost:4700**. It starts by itself when a command needs it, and at login on Linux with systemd.
Run the first command again to update. [INSTALL.md](INSTALL.md) has the details for each system.

> [!NOTE]
> On a Mac older than macOS 26, review in Chrome, Edge or Firefox. Safari can't open the mockups there.

Then give your agent the [`design-rounds`](skills/README.md) skill, which teaches it the whole process, and ask:

> Use design-rounds to explore a new look for the dashboard. Show me four very different directions, on an iPad and an
> iPhone.

## Commands

Your agent runs most of these. A round, from start to finish:

```sh
mockups new web-app --name "Web app" --device ipad-10:landscape --device iphone-14:portrait
mockups page add dashboard --title "Dashboard" --phase language
mockups round add dashboard/r1 --title "Six directions" --kind divergent --brief-file brief.md --questions-file questions.json
mockups add dashboard/r1/a-chat --file a-chat.html --label "A · Chat first" --lead "The chat is the front door." \
  --state default= --state open=sidebar=open
mockups validate dashboard/r1 --browser   # broken links, console errors, sideways scrolling
mockups shoot dashboard/r1                # the agent looks at its own work; --sheet puts it all in one image
mockups present dashboard/r1              # freezes v1, notifies you and prints the link
mockups wait dashboard/r1 --sheet         # returns when you answer
mockups log dashboard/r1 --version 1 "The chat stays, but the sidebar starts closed."
```

<details>
<summary><b>Continuing, comparing and checking</b></summary>

```sh
mockups list                              # sets of this repo; `mockups use` chooses one
mockups context                           # all an agent needs to continue someone else's work
mockups inbox                             # what waits for you, and for an agent
mockups diff dashboard/r1                 # what changed since the last version, in words and pictures
mockups check dashboard --url http://localhost:3000/     # how the build differs from the approved mockup
mockups a11y dashboard/r1                 # advice, never a gate
mockups feedback dashboard/r1 --sheet     # your comments again, drawn where you put them
mockups import <folder>                   # bring a set in; `mockups export` copies one out
```

</details>

<details>
<summary><b>Managing the app</b></summary>

```sh
mockups status | start | restart | stop | logs
mockups restart --lan        # review on a phone or tablet; --no-lan turns it off
mockups service uninstall    # don't start at login
```

With `--lan`, anyone on your network can look at every project. Only devices that scanned the QR code can change anything.

</details>

<details>
<summary><b>Writing a mockup</b></summary>

A mockup is an HTML page. It reads `?theme=light|dark` and its own state parameters, and should load the runtime:

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<script src="/_mockups/runtime.js"></script>
```

The runtime sets `data-theme` on `<html>`, and `--safe-top`, `--safe-right`, `--safe-bottom` and `--safe-left` for the
device's safe areas. `mockups path dashboard/r1` prints the folder, so files can also be written straight into it.

Work is organized as **project → mockup set → page → round → variation → state**. A project is a codebase, recognized by
its git remote, so every worktree leads to the same one. A set is one design effort in it, with its own spec, devices and
tokens.

</details>

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to start, and
[SECURITY.md](SECURITY.md) how to report a security problem in private.

- [docs/CONTRACT.md](docs/CONTRACT.md) defines the files, commands, app and security.
- [docs/DECISIONS.md](docs/DECISIONS.md) records what was decided, and why.
- [AGENTS.md](AGENTS.md) is for coding agents that work on this repository.

## License

[MIT](LICENSE). [Third-party notices](THIRD_PARTY_NOTICES.md) covers the font and libraries in the built package.
