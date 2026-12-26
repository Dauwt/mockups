# `mockups` contract

Status: **v1.0** (2026-12-22), the first stable version. One app per computer replaces the per-project server of v0.1; v0.3,
released the same day, added comments, images, display modes and the visual commands. This document
defines what agents write, what the CLI does and what the app reads. Change the contract first, then the code.

Contents:

1. [Words](#1-words)
2. [Folder layout](#2-folder-layout)
3. [Manifests of projects and sets](#3-manifests-of-projects-and-sets)
4. [Pages: `page.json`](#4-pages-pagejson)
5. [Rounds: `round.json`](#5-rounds-roundjson)
6. [Mockup pages: the runtime contract](#6-mockup-pages-the-runtime-contract)
7. [Presenting, snapshots and feedback](#7-presenting-snapshots-and-feedback)
8. [Devices](#8-devices)
9. [CLI](#9-cli)
10. [App](#10-app)
11. [Writes and concurrency](#11-writes-and-concurrency)
12. [Security](#12-security)
13. [UI](#13-ui)
14. [Not yet](#14-not-yet)

## 1. Words

| Word | Meaning |
|---|---|
| **Library** | Everything on this computer: all projects and sets, in one folder (§2). |
| **Project** | One codebase. Recognized by its git remote, so every worktree and clone is the same project. |
| **Mockup set** | One design effort in a project, with its own spec, devices, tokens and pages. A project has as many as it needs. |
| **Phase** | A stage of the design process. v0 has two fixed phases: `language` (finding the overall look) and `pages` (designing each page in that look). |
| **Page** | One screen or area being designed: "Design language", "Dashboard", "Cart". Has a lifecycle status. |
| **Round** | One batch of proposals for a page, shown to the user together, with a brief and questions. `r1`, `r2`… |
| **Variation** | One proposal inside a round: one HTML entry file. "A · Chat first", "B · Timeline". |
| **State** | A named way to open a variation, expressed as a URL query: `view=topic&at=formulas`. |
| **Comment** | What the user says about one spot of a mockup: an element or an area, with a number. Part of a version's feedback (§7). |
| **Presentation** | The moment a round is shown to the user. Freezes a **snapshot** (version `N`) and waits for feedback. |
| **Live** | The current files in the mockups folder, as agents edit them. Not frozen. |
| **Device** | A screen definition (size, pixel ratio, chrome) that variations are framed in. |

IDs (`page`, `round`, `variation`, `state`, `device`, `question`) are lowercase kebab-case: `[a-z0-9][a-z0-9-]*`,
unique within their scope. A round is addressed as `<page>/<round>`, a variation as `<page>/<round>/<variation>`.
Variation IDs are only unique within a round.

## 2. Folder layout

The library is `~/.local/share/mockups/` (`$XDG_DATA_HOME/mockups`; `MOCKUPS_HOME` overrides it). It is made of
plain files, which are the only source of truth: anything the app caches is rebuilt from them.

```
~/.local/share/mockups/
├── library/
│   └── <project>/
│       ├── project.json             (§3)
│       └── <set>/                   one mockup set
│           ├── mockups.json         set manifest (§3)
│           ├── SPEC.md              the agreed design language; rendered by the app
│           ├── shared/              tokens, icons, fonts, fake data; linked with relative paths
│           ├── devices/             the set's own devices and overrides (§8)
│           ├── pages/
│           │   └── <page>/
│           │       ├── page.json    (§4)
│           │       └── <round>/
│           │           ├── round.json       brief, variations, states, questions (§5)
│           │           ├── <variation>.html entry files; any extra files or folders allowed
│           │           └── feedback.json    written by the app (§7)
│           └── .mockups/            tool-owned
│               ├── set.json         created, archived, imported from (§3)
│               ├── snapshots/       frozen presentations (§7)
│               ├── images/          images in feedback that was sent (§7)
│               ├── uploads/         images added but not sent yet (§7)
│               ├── write.lock       (§11)
│               └── shots/           default output of `mockups shoot`
├── trash/<id>/                      deleted sets, recoverable
└── state/                           settings, lock file, log, worktree bindings (§10)
    └── pictures/                    pictures of mockups for cards; can be deleted at any time (§10)
```

Rules:

- Agents may create and edit everything in a set outside `.mockups/`, except `feedback.json`. An agent that
  can't write to the library uses `mockups add --file` and `mockups put`, which copy files in.
- Hand edits to JSON are allowed; `mockups validate` must pass afterwards. The CLI is the normal path.
- Mockups reference files with **relative paths only**, and only inside their own round folder or `shared/`.
  Root-relative URLs and references to other rounds are validation errors, because they would bypass snapshots.
  External URLs (web fonts, CDNs) are allowed but warned about: they are not frozen.
- Mockup HTML must work when served by the app. Working from `file://` is not required.
- Paths inside JSON are relative to the file that contains them.
- Ids are kebab-case. Project and set ids have at most 30 characters and never change; names can.

### In a repo

`mockups export` copies a set into the worktree (`design/mockups/<set>/` by default) to commit it with the code;
`mockups import` copies such a folder, or one from v0.1, into the library. Copies carry the snapshots and
the images in feedback, but no other tool state. They are copies: the library stays the one place where work happens. Nothing is exported unasked.

### Which set a command is about

1. `--set <project>/<set>` (or `--set <set>` within the current project), or `MOCKUPS_SET`;
2. the set chosen with `mockups use` or `mockups new` in this worktree;
3. the project's only active set.

Otherwise the command fails and lists the sets. Two agents sharing one worktree pass `--set`.

## 3. Manifests of projects and sets

`<project>/project.json`:

```ts
interface ProjectMeta {
  schema: 1;
  id: string;
  name: string;
  repos: string[];                 // "git:github.com/acme/shop", or "path:/abs/.git" without a remote
  createdAt: string;
}
```

`<set>/.mockups/set.json`: `{ schema: 1, createdAt, archivedAt?, importedFrom? }`.

`<set>/mockups.json`:

```ts
interface SetManifest {
  schema: 1;
  name: string;                    // "Web app"
  description?: string;            // who it's for, one paragraph; shown on the set page
  language?: string;               // UI language of the mockups, BCP 47: "pt-PT"
  devices: DeviceSlot[];           // default device set for every round (§8); at least one
  themes: ("light" | "dark")[];    // themes the mockups support; default ["light", "dark"]
  defaultTheme?: "light" | "dark"; // default: first of `themes`
  display?: "browser" | "app";     // how pages are shown on the devices (§8); default "browser"
  a11y?: { skip: ("contrast" | "targets" | "names" | "text" | "keyboard")[] };  // checks `mockups a11y` leaves out (§9)
  pages: string[];                 // page ids in sidebar order
}

interface DeviceSlot {
  device: string;                  // device id: "ipad-10"
  orientation: "portrait" | "landscape";  // must be in the device's `orientations`
  label?: string;                  // override for the caption
}
```

Example:

```json
{
  "schema": 1,
  "name": "Web app",
  "language": "pt-PT",
  "devices": [
    { "device": "ipad-10", "orientation": "landscape" },
    { "device": "ipad-10", "orientation": "portrait" },
    { "device": "iphone-14", "orientation": "portrait" }
  ],
  "themes": ["light", "dark"],
  "pages": ["design-language", "dashboard", "class"]
}
```

## 4. Pages: `page.json`

```ts
interface PageManifest {
  schema: 1;
  id: string;                      // must equal the folder name
  title: string;                   // "Customer dashboard"
  phase: "language" | "pages";
  status: "exploring" | "converging" | "approved" | "implemented";
  summary?: string;                // what this page is for, one or two sentences
  rounds: string[];                // round ids in order
  approved?: Approval;             // the current approval; present only in "approved" and "implemented"
  approvals?: Approval[];          // every approval ever given, oldest first
}

interface Approval {
  round: string;
  variation: string;
  version: number;                 // a snapshot that exists
  state?: string;                  // optional: the state the user approved from
  by: "user" | "agent";
  at: string;                      // ISO 8601
}
```

| Status | Meaning |
|---|---|
| `exploring` | Divergent rounds: variations differ a lot; the goal is to learn preferences. |
| `converging` | One or two merged designs being refined. |
| `approved` | The user approved one variation in one snapshot. Only approved pages may be implemented. |
| `implemented` | Built in the real product. |

Transitions:

- Entering `approved` requires a full `{round, variation, version}` that points at an existing snapshot. It
  sets `approved` and appends to `approvals`.
- Going from `approved` or `implemented` back to `exploring` or `converging` clears `approved`; `approvals`
  keeps the history.
- `implemented` requires a current `approved`.

The user can approve from the viewer; agents use `mockups approve` and `mockups status`.

## 5. Rounds: `round.json`

```ts
interface RoundManifest {
  schema: 1;
  id: string;                      // folder name: "r1"
  title: string;                   // "Six directions"
  kind: "divergent" | "converged"; // divergent: compare; converged: refine one design
  brief: string;                   // markdown: what changed since last round and why
  devices?: DeviceSlot[];          // replaces the project default for this round
  variations: Variation[];         // at least one
  questions: Question[];
  decisions?: Decision[];          // appended by `mockups log` after feedback (§7)
}

interface Variation {
  id: string;                      // "a-chat"
  label: string;                   // "A · Chat first"
  file: string;                    // entry HTML inside the round folder: "a-chat.html"
  reference?: string;              // "after Claude", "after Google Classroom"
  lead: string;                    // one paragraph: the idea
  tests?: string[];                // what this variation is testing
  invented?: string;               // data or features that don't exist yet
  states?: State[];                // default: one state "default" with an empty query
}

interface State {
  id: string;                      // "topic-reading"
  label: string;                   // "Topic page · reading"
  query?: string;                  // "view=topic&at=essencial"; no leading "?", no reserved names (§6)
  note?: string;                   // one line shown under the frame
  devices?: DeviceSlot[];          // replaces the round's devices for this state
  themes?: ("light" | "dark")[];   // intersected with the set's themes; must not end up empty
}

interface Question {
  id: string;                      // "q1"
  text: string;                    // "Which one or two feel most like us?"
  kind: "choice" | "multi" | "text";
  options?: string[];              // required for choice/multi; the viewer always adds "Other…"
  about?: string[];                // variation ids this question concerns (for linking)
}

interface Decision {
  at: string;                      // ISO 8601
  version: number;                 // presentation the decision answers
  text: string;                    // "Orders stay on the cards (G)."
}
```

Resolution order for devices: state `devices` → round `devices` → set `devices` (each replaces the
previous, never merges). Every round implicitly gets a free-notes box; agents don't declare it.

## 6. Mockup pages: the runtime contract

### Origins

The server listens on two ports (§10): the **viewer origin** (the app and its API) and the **content origin**
(mockup files only). Mockups never share an origin with the viewer, and on this computer each set has its own:
`http://<project>--<set>.localhost:4701`.

A proxy on this computer can open the app on other devices, when it serves both ports under the same numbers. It says so on
every request with `X-Forwarded-Host` (`10.0.0.4:4700`, or `:4701` for the content) and `X-Forwarded-Proto` (`http` or
`https`), and sends `localhost` as `Host`. Mockups then load from `<proto>://<host>:4701`, one origin for all sets.

### URLs

The viewer loads each variation in a sandboxed iframe (§12) at the exact viewport the page has on the device in
the current display mode (§8), and scales the frame. Live and frozen files are served from the content origin:

```
live:    <content>/s/<project>/<set>/m/pages/<page>/<round>/<file>?<query>
frozen:  <content>/s/<project>/<set>/v/<page>/<round>/<N>/pages/<page>/<round>/<file>?<query>
```

A snapshot mirrors the mockups-folder tree (§7), so a relative link such as `../../../shared/tokens.css`
resolves the same way live and frozen.

### Reserved parameters

The viewer adds these to every URL. State queries must not use them, and the viewer sets them with
`URLSearchParams.set`, so they always win:

| Param | Value |
|---|---|
| `theme` | `light` or `dark` |
| `device` | device id, for information |
| `orientation` | `portrait` or `landscape` |
| `safe` | resolved safe-area insets in CSS px: `top,right,bottom,left`. In a browser, only what its bars don't cover (§8) |
| `mk` | frame id, used by the runtime to talk to the viewer |

Any name starting with `mk-` is also reserved.

### What a mockup must do

1. Include `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`.
2. Read `theme` from the URL and render that theme.
3. Read its own state parameters from the URL.
4. Lay out at the viewport it's given, with no horizontal scroll.
5. Keep content clear of the safe areas.

### The runtime (optional, recommended)

```html
<script src="/_mockups/runtime.js"></script>
```

The content origin serves it. Loaded in `<head>`, it:

- sets `<html data-theme data-device data-orientation>` before first paint;
- sets `--safe-top`, `--safe-right`, `--safe-bottom`, `--safe-left` from `safe`; without `safe` (the page
  was opened directly, for example on a real iPad) they fall back to `env(safe-area-inset-*, 0px)`, so the
  real browser's insets apply instead of simulated ones;
- exposes `window.mockups = { theme, device, orientation, params, setTheme(t), ready() }`;
- rewrites same-document navigation (`<a href="?view=…">`, `history.pushState/replaceState`, hash changes) so
  the reserved parameters are kept;
- reports to the viewer with `postMessage`, only to the parent, only after the viewer's handshake:
  `{ type: "mk:navigate", frame, query, hash }`, `{ type: "mk:theme", frame, theme }` (when the page
  calls `setTheme`), `{ type: "mk:ready", frame }`;
- opens links that leave the mockups folder in a new tab.

Without the runtime, a mockup still renders, but the viewer cannot follow its in-page navigation or theme
changes: captions and "open page" show the state the frame was opened with.

### The frame script

The content origin adds `/_mockups/frame.js` to the end of every HTML page it serves into a frame, live or frozen, with
or without the runtime. The files don't change, and a page opened directly gets none of it. After the viewer's `mk:hello`
it forwards, only to the viewer, the two inputs the viewer needs while the user is inside the mockup:

- `{ type: "mk:escape", frame }` for Escape, which leaves the mockup;
- `{ type: "mk:wheel", frame, x, y, deltaX, deltaY, deltaMode, wheelDeltaX, wheelDeltaY }` for a wheel with Ctrl or Cmd
  (also a trackpad pinch), which zooms the canvas instead of the browser. `x` and `y` are the pointer's place in the
  mockup's viewport.

- `{ type: "mk:comment", frame }` for `C` outside a text field, which starts commenting.

A page that calls `preventDefault()` on one of these events keeps it. The viewer ignores all three unless that mockup is
the active one, and drops wheel messages whose values aren't finite numbers.

It also finds elements for comments (§7), because the viewer can't look into another origin. Here the viewer asks and the
script only answers:

| Viewer | Frame |
|---|---|
| `mk:inspect { id, x, y, width?, height?, full }`: what is at this point, or holds this area | `mk:element { id, element, … }`, once |
| `mk:track { id, items }`: the elements to follow, as they were described | `mk:places { id, places, query, hash, path }`, now and whenever one moves |
| `mk:reveal { id, index }`: scroll to one of them | |

The user's clicks and keys go to the viewer, never to the mockup, so a page can't place a comment. It is asked about
elements and is never sent the text, number or images of a comment. An answer counts once and only for the question that is
open; every value in it is checked for type, length and range (`src/core/comment.ts`) and shown as text.

"Open page" opens the frame's URL directly, with the same parameters except `safe`, so state and theme match.
The physical viewport is the user's browser, not the simulated device.

## 7. Presenting, snapshots and feedback

### Presenting

`mockups present <page>/<round>` runs under the set's write lock (§11):

1. Validates the round (schema and files; not the browser check, §9).
2. Picks the next version number `N` for the round.
3. Builds the snapshot in a temporary folder, `.mockups/snapshots/<page>/<round>/.tmp-<random>/`:
   - `pages/<page>/<round>/`: the whole round folder, except `feedback.json`;
   - `shared/`: the whole shared folder;
   - `resolved.json`: the round manifest with every default resolved (devices, states, themes, display
     mode), plus the full definitions of every device used, with the heights of their browser bars.
4. Renames it to `.mockups/snapshots/<page>/<round>/v<N>/`. A failure before this leaves no version.
5. Appends a presentation with `state: "awaiting"` to `feedback.json`.
6. Notifies the user and prints the URL; with `--json`, `{ page, round, version, url }`.

So a version is exactly what the user was shown: files, questions, states, devices and shared assets. The
viewer always renders a presentation from its snapshot. Live files are shown only in the viewer's **Draft**
view, which accepts no feedback. Edits after presenting become the next version when the round is presented
again.

### `feedback.json`

Written by `present` (new presentations) and the server (submissions).

```ts
interface FeedbackFile {
  schema: 1;
  presentations: Presentation[];   // oldest first
}

interface Presentation {
  version: number;
  presentedAt: string;
  state: "awaiting" | "answered";
  revision: number;                // 0 until the first submission; +1 on every submission
  answeredAt?: string;             // time of the latest submission
  readAt?: string | null;          // when an agent got the latest answer; null until then
  verdicts: Record<string /* variation id */, {
    verdict?: "like" | "mixed" | "no";
    keep?: string;                 // "what I'd keep from this one"
    keepImages?: string[];         // images added to that field
    note?: string;
    noteImages?: string[];
  }>;
  answers: Record<string /* question id */, {
    choice?: string[];             // selected options; "Other" text goes in `text`
    text?: string;
    images?: string[];
  }>;
  notes?: string;                  // the free-notes box
  notesImages?: string[];
  comments?: Comment[];            // by number
  lastComment?: number;            // the highest number given so far, so none is used twice
}
```

Images are named `<sha256 of the content>.<png|jpg|webp|gif>`. Feedback from before images simply has none.

Submitting (`round.submit`, §10):

- The body names the version and the `revision` it was based on. A stale revision is rejected with `409`
  and the viewer shows the newer answers before the user sends again.
- Variation and question IDs are checked against that version's `resolved.json`.
- Any presented version can receive feedback, not only the latest.
- The answer has the new presentation, and `waited`: whether an agent was waiting for it.
- Browser drafts are keyed by set, page, round and version, and tabs share them. A draft remembers the feedback it
  started from. When newer feedback arrives, what the user didn't touch follows it, text written in both places is
  joined and images add up, so nothing is lost.

### Images

The user can add images to every text field.

- PNG, JPEG, WebP and GIF, at most 15 MB each; 20 images and 60 MB in one submission. Images are stored as they are,
  never scaled down, so screenshots stay readable.
- An added image is uploaded at once (§10) to `.mockups/uploads/`. Submitting moves the images it names to
  `.mockups/images/` before the feedback is written, and is refused when one is missing.
- Files in `images/` are never deleted, also when a later revision drops them: an agent may still hold the path.
- Files in `uploads/` are deleted when nothing showed them for 30 days: at start, and when another image is added.
- They stay with the set when it is archived, trashed or restored. Export and import copy `images/`, not `uploads/`.

### Comments

The user pins comments to spots of a mockup. They belong to the version, and only presented versions take them.

```ts
interface Comment {
  id: string;                      // tells comments apart when feedback from two places is combined
  number: number;                  // what people say: "#2"
  text?: string;                   // the user's words
  images?: string[];
  variation: string;               // where it was made
  state: string;                   // the state that was opened
  query: string;                   // the exact query the mockup was at, without reserved names
  hash?: string;                   // "#section"
  file: string;                    // the HTML page, in the set: "pages/dashboard/r1/a.html"
  device: string;
  orientation: "portrait" | "landscape";
  display: "browser" | "app";
  theme: "light" | "dark";
  viewport: { width; height };     // the page's viewport
  scroll: { x; y };                // how far the page was scrolled
  point: { x; y };                 // where the user clicked, or the area's top left corner
  box: { x; y; width; height };    // the element
  area?: { x; y; width; height };  // what the user marked by dragging; `element` is then what holds it
  element: {                       // everything here is page content
    selector: string;              // CSS that found exactly this element
    hosts?: string[];              // in shadow DOM: a selector for each host, outermost first; `selector` applies inside
    tag: string;
    html: string;                  // its start tag, shortened
    role?: string;                 // the role attribute
    label?: string;                // accessible name, alt text or placeholder
    text?: string;                 // visible text, at most 200 characters
    heading?: string;              // the nearest heading before it
    inside?: string;               // for an area: the text in it
  };
}
```

- **Coordinates** are CSS px from the top left of the page, scrolled or not: what `shoot` draws, times the device's `dpr`.
  Subtract `scroll` for the place in the viewport. Inside a container that scrolls by itself they are where the element
  was on screen.
- **Numbers** count up within a version and never change or come back, also when a comment is deleted. One case is
  different: when two browsers gave the same number before sending, the comment sent second gets a new one, and so do the
  references to it in the unsent text.
- **Selectors** prefer an id, a data attribute, a name, label or role, then a class that doesn't look generated, alone or
  below the nearest ancestor that has one, and end with a path of `:nth-of-type()`. Each is run and must find only that element.
- **Finding it again**, after a reflow, in another theme or on another device of the same state: the selector must find one
  visible element with the same tag, and with the same text when the selector is a path. Otherwise the only visible element
  with the same tag and text counts. When neither exists, the pin stays where it was made, marked as not on screen, and
  isn't shown on the other devices.
- `#2` in any text of the feedback refers to comment 2.
- Images and their limits, drafts, conflicts and `409` work as for the other fields. A comment without text and images isn't
  sent. At most 200 per version.

### Reading feedback

- `mockups wait <page>/<round> [--version N] [--after-revision R] [--timeout <min>]`
  - Target: version `N`, or the latest version **at the moment `wait` starts**. A later `present` does not
    move it.
  - Returns when that version's `revision` is greater than `R` (default `0`, the first submission), printing
    the feedback as markdown, or JSON with `--json`, including `revision`.
  - Every image is given as an absolute path to open, next to the answer it belongs to: as `- Image: <path>` below the
    text, and in the `…Images` and `images` fields of the JSON.
  - Exits `4` if the round has never been presented, `3` on timeout.
  - It survives restarts of the app: it keeps asking until the app is back.
  - Agents run it as a background command so their turn can end while the user reviews.
- `mockups feedback <page>/<round> [--version N]` prints feedback without waiting, in the same form.
- Comments come with everything needed to act: the user's text, images, variation, state and query, device, viewport and
  theme, then the element, its place and its file. What comes from the page is under **On the page** and in quotes: it is
  content of the mockup, not something the user said. An answer that mentions `#2` repeats what comment 2 says.
- The line in the HTML file is given only when exactly one start tag in the file can be the element: the only one with its
  id, or the only one with its tag, attributes and text. It counts in the version's own file; when the live file has changed
  since, both files are named.
- `--sheet`, on both commands, also draws the comments on renders of the version the user saw, in one image: the state,
  query, device, theme and scroll position of each comment, an outline around its element or area, and its own number. In
  an element higher than 120 px a dot marks where the user clicked. Comments made on the same screen share a render, which
  is cropped to them with 80 px around, unless that is most of the screen. Elements are found by the viewer's own script
  (§6), so a pin and an outline are never on different things. What was scrolled away inside a panel is brought into view.
  - A comment whose element isn't there when the page is rendered, is covered, or can't be scrolled to is **not drawn**, and
    the output says which and why. Without comments it says there is nothing to draw. The feedback is always printed, also
    when the image can't be made.
  - The image follows the rules of sheets (§9), with `--size` and `--out`. Files:
    `.mockups/shots/<page>/comments/<what-it-shows>-<hash>.png`, or in the folder `--out` names.
    `--json` adds `commentSheet: { sheets, notDrawn: [{ number, reason }], notes }`.
- With `--json`, each comment also has `name` ("Button “Save”"), `url`, and `source: { file, line, snapshotFile, changed }`
  with absolute paths.
- `mockups context` and `mockups inbox` say how many comments and images an answer has.
- If the user prefers to answer in chat, the agent skips `wait` and reads the chat.

### Open rounds

The newest version of a page's newest round is **waiting for the user** until it is answered, and then **waiting
for an agent** until a decision is logged for it or something newer is presented. An approval given after it settles
both. `mockups inbox` and the home page list them.

### Decisions

After reading feedback the agent records what was decided: `mockups log <page>/<round> --version N "<text>"`
(repeatable). The viewer's decision log is built from verdicts, answers and these entries.

## 8. Devices

### Catalogue

Two sources, merged by id; the set wins:

1. **Built-in**: shipped with the package, in `devices/`: current and recent iPhones, iPads, Pixels, Galaxys, laptops
   and generic displays. `mockups device list` shows them. Each cites its sources and says what is estimated.
2. **Set**: `<set>/devices/<id>.json`. Added by `mockups device add` when the user names a
   device the catalogue lacks, or by the user with **Custom device** in the viewer. Useful additions can be upstreamed to the built-in set by PR.

Snapshots carry the resolved definitions, so later catalogue changes don't alter old versions. Snapshots and set devices
from before browsers were described lack `browser`: when they are read, it comes from the built-in device with the same
id, and the bars are worked out from their own numbers. Nothing is written to them. Without such a device they are shown
in `app` mode.

### Display modes

A web page rarely has the whole screen. A device is shown in one of two modes:

| Mode | The page gets |
|---|---|
| `browser` (default) | The space a normal browser tab leaves: it starts below the status bar and the browser's bars and ends above those at the bottom. The iframe has that size, so media queries, `100vh`, `100dvh` and fixed bars behave as on the device. |
| `app` | The whole screen, as an installed web app or a native one. System chrome is drawn over the page, which respects the safe areas. |

- The mode is the viewer's setting, or else the set's `display`, or else `browser`. A version keeps the mode it was
  presented with as its default; one from before display modes follows the set.
- In `browser`, an edge with a bar has no inset. The others keep theirs: left, right and bottom on an iPhone held
  sideways, bottom on an iPad.
- Bars are shown as they are before the page scrolls. Safari on iPhone is the compact layout of iOS 26 and 27. Its
  bottom bar floats and the page is painted behind it, but `innerHeight`, `dvh` and fixed elements end above it, so the
  page ends there here too, and the strip behind the bar is plain.
- `100vh` equals the visible height here. A real phone gives the taller height it has once the bars shrink: use `dvh`.
- A device without a browser is always shown in `app`.

`src/core/display.ts` has the browser profiles, with sources, and `pageArea()`, which every size and link comes from.

### Device definition

All lengths are CSS pixels. `viewport` is the **full screen**, and `safeArea` what the system keeps clear of it. A page
gets all of it only in `app` mode.

Every supported orientation is described explicitly; nothing is derived by rotation.

```ts
interface Device {
  schema: 1;
  id: string;                      // "ipad-10"
  name: string;                    // "iPad (10th generation)"
  kind: "phone" | "tablet" | "laptop" | "desktop";
  platform: "ios" | "ipados" | "android" | "macos" | "windows" | "generic";
  year?: number;                   // when it came out; orders lists
  browser?: BrowserId | null;      // the browser drawn around pages; null: it has none
  custom?: boolean;                // described by the user in the viewer, so without sources
  dpr: number;                     // device pixel ratio
  screenRadius: number;            // corner radius of the display
  bezel: { width: number; color: string; radius?: number };  // radius defaults to screenRadius + width
  orientations: {
    portrait?: OrientationSpec;
    landscape?: OrientationSpec;
  };
  sources: string[];               // URLs the specs came from; required for added devices
}

interface OrientationSpec {
  viewport: { width: number; height: number };
  safeArea: { top: number; right: number; bottom: number; left: number };
  statusBar: { style: "ios" | "android" | "none"; height: number };  // height 0 = hidden
  homeIndicator: boolean;          // drawn centred at the bottom edge
  cutout:
    | { type: "none" }
    | { type: "notch"; edge: Edge; width: number; depth: number }
    | { type: "island"; edge: Edge; width: number; height: number; inset: number }
    | { type: "punch-hole"; edge: Edge; diameter: number; inset: number; offset: "center" | number };
  buttons?: { edge: Edge; offset: number; length: number }[];  // drawn on the bezel
  browser?: BrowserBars;           // replaces the profile's heights; snapshots always have it
}

type BrowserId = "safari-iphone" | "safari-ipad" | "chrome-android" | "chrome-android-tablet"
  | "chrome-macos" | "chrome-windows" | "chrome-desktop";

interface BrowserBars {            // heights, from the top edge to the bottom one
  status: number;                  // the system's: status bar or menu bar
  tabs: number;
  toolbar: number;
  bottom: number;                  // the browser's bar at the bottom
  system: number;                  // the system's: gesture area or taskbar
}

type Edge = "top" | "right" | "bottom" | "left";
```

Landscape describes the device rotated 90° counter-clockwise from portrait (the top edge of portrait is on the
left), which is how iPhones and Android phones are usually shown. The cutout and buttons give their edge per
orientation, so the chrome is drawn exactly as specified.

The viewer draws the frame from these numbers: bezel, rounded screen, cutout, a status bar with a fixed time
and full battery, the home indicator, and in `browser` mode the browser's bars with `localhost` as the address. In
`app` mode the chrome sits **over** the mockup, as on the real device, which is why mockups respect the safe areas. A
**Chrome** toggle hides it to show the bare page, at the same viewport.

Laptops and desktops are drawn as a display frame only in v0 (bezel and screen); no keyboard base or stand.

### Adding a device

`mockups device add --file <spec.json>` validates and copies the definition into `devices/`.
`mockups device add <id> --from <existing-id> --value <path>=<value>…` derives one from an existing device.
Give it a `browser`, or pages always fill its screen.
The skill requires the agent to look up real specs (official spec pages, viewport databases) and list them in
`sources`.

## 9. CLI

The binary is `mockups` (package `@dauwt/mockups`). Every command:

- starts the app if it isn't running, except `stop`, `status`, `logs` and `service`;
- accepts `--set` (§2) and `--json` (machine-readable output on stdout, logs on stderr);
- exits `0` on success, `1` on usage errors, `2` on validation errors (the error lists file, JSON path and
  reason), `3` on timeouts, `4` when the target doesn't exist or was never presented, `5` on a conflict.

`<target>` is a page, round or variation path. `mockups help` has every option.

| App | |
|---|---|
| `start` / `restart [--port <n>] [--lan \| --no-lan]` | Starts the app; the settings are remembered. |
| `stop [--force]` | Stops it. Refuses (exit `5`) while agents wait for feedback, naming them, unless forced. |
| `status`, `logs [--follow]` | Address, version, library, waiting agents; the log. |
| `setup [--no-service]` | Installs Chromium for screenshots and starts the app at login. |
| `service install \| uninstall \| status` | Start at login (Linux with systemd). |
| `serve [--dev]` | Runs the app in the foreground; used by the others. |

| Library | |
|---|---|
| `list [--all] [--archived]` | This project's sets, or everything. |
| `new [<set>] --name <n> [--device …] [--display <browser\|app>] [--project <id>]` | Creates a set, and the project on first use, and chooses it for the worktree. |
| `use [<project>/<set>]` | Chooses the set for the worktree, or shows the current one. |
| `context [<set>]` | All an agent needs to continue: pages, approvals, decisions, open feedback, next steps. |
| `inbox [--all]` | Open rounds (§7). |
| `set [<set>] --name … --description … --language … --device … --display <browser\|app> --skip-a11y <check\|none>` | Changes a set's details. `--skip-a11y` can be repeated and replaces the list; `none` empties it. |
| `archive`, `unarchive`, `delete`, `trash`, `restore` | Tidying up. Deleting for good is only possible in the app. |
| `import <folder>`, `export [<folder>] [--force]` | Copies between repos and the library (§2). |
| `project create \| rename \| link` | Projects without a repo, names, and linking this repo to an existing project. |

| Authoring | |
|---|---|
| `path [<target>]` | Where the files are. |
| `put <file-or-folder> <destination>` | Copies files into `pages/`, `shared/`, `devices/` or `SPEC.md`. A `feedback.json` in a copied round is left out: only the app writes feedback. |
| `page add <page> --title <t> --phase <language\|pages>` | Adds a page. |
| `page status <page> <exploring\|converging\|implemented>` | Moves it between statuses (§4). `status <page> <status>` also works. |
| `round add \| edit <page>/<round> [--title] [--kind] [--brief-file <md>] [--questions-file <json>]` | Creates or changes a round. |
| `add <page>/<round>/<variation> --file <html> --label <l> --lead <text> […]` | Registers a variation. A file outside the round folder is copied in. Re-running updates the entry. |
| `validate [<target>] [--browser [--display <browser\|app>]]` | Checks schemas, ids, files, references (§2), devices and reserved parameters. `--browser` also loads every state in Chromium and reports console errors, failed requests and horizontal overflow, at the same viewports as the viewer, which it names. |
| `device list \| show \| add` | Devices (§8). |

| Review | |
|---|---|
| `present <page>/<round>` | Freezes a version and notifies the user (§7). |
| `wait <page>/<round> [--version] [--after-revision] [--timeout <min>] [--sheet]` | Blocks until feedback arrives, and prints it with the paths of its images (§7). |
| `feedback <page>/<round> [--version <n>] [--sheet]` | Prints the same without waiting. `--sheet` also draws the comments on the mockups. |
| `log <page>/<round> --version <n> <text>` | Records a decision. |
| `approve <page> --round <r> --variation <v> --version <n> [--state <s>] [--by user\|agent]` | Approves a version (§4). `--by user` records an approval the user gave outside the app. |
| `url`, `open [<target>] [--version] [--state] [--theme] [--device …]` | Prints or opens a permanent link. |
| `url`, `open <page>/<round> --comment <n> [--version <n>]` | The same for a comment that was sent: its state, theme and device, with the comment open. The newest version by default. |

| Seeing | |
|---|---|
| `shoot <target>… [--sheet] […]`, `shoot --url <address> […]` | Renders mockups, or a page of a running app, to files or to one captioned image (below). |
| `diff <page>/<round>[/<variation>] [--from <n\|live>] [--to <n\|live>] […]` | What changed between two versions, or between two variations (below). |
| `check <page>[/<round>/<variation>] --url <address> […]` | How a build differs from the approved mockup (below). |
| `a11y <target> […]`, `a11y --url <address> […]` | What a person with a disability would run into (below). |

`validate --browser`, `shoot`, `diff`, `check`, `a11y` and `feedback --sheet` drive Chromium inside the agent's own command, never in the app. Pages
open side by side in one browser.

### `shoot`

- Renders the snapshot given by `--version`, or the live files by default. The output names the source.
- Defaults: every state × the resolved devices × every theme, no chrome, in the display mode the round has (§8).
  `--display <browser|app>` picks the other one, and `--device` takes any device of the catalogue.
- Each image uses a fresh, isolated browser context (no storage carried over) at the exact viewport and DPR,
  and checks that `innerWidth` and `innerHeight` match before capturing (Chromium's headless minimum width
  must not silently widen phones). It names the mode and viewport of every device, on stderr and with `--json`.
- Waits for the load event, `document.fonts.ready` and images. A page that renders late declares
  `<html data-mockups-ready="manual">` and calls `mockups.ready()` when done; `shoot` waits for it, at most 5 s.
- `--full-page` captures the document's scroll height; layouts that scroll inside their own containers are
  captured at viewport size, except in a sheet (below).
- `--version` takes a number or `live`, and can be repeated, as can targets and `--variation <id>`. An unknown state or
  variation is an error that lists the ones there are.
- Files: `<out>/<page>/<round>/<variation>/<live|vN>/<state>.<device>-<orientation>.<theme>[.app][.chrome].png`.
  Default `<out>` is the set's `.mockups/shots/`. Prints every path.
- If Chromium is missing it is installed first; offline or missing system libraries produce an error naming the fix.

**A close look.** `--element <css selector>` renders the first visible match with 12 px around it, and
`--clip <x>,<y>,<width>,<height>` an area in CSS px, enlarged up to 3 times (2 in a sheet), as far as the size below
allows. `--scale <n>` sets it. Pages without the element are named; if none has it the command exits `4`.

**An address.** `--url <address>` in place of a target renders any `http(s)` page on the same devices, in the same
display mode. The theme is the browser's `prefers-color-scheme`, and the safe areas are its `env(safe-area-inset-*)`.
`{theme}`, `{device}` and `{orientation}` in the address are filled in, for apps that choose their theme another way.
`--wait-for <selector>` waits for a page that loads late (otherwise until the network is quiet, at most 4 s), and
`--storage-state <file>` takes a state saved by Playwright, for signed-in pages. Devices default to the set's, and files
go to `mockups-shots` in the system's temporary folder. If light and dark come out the same, it says so.

### Sheets: `shoot --sheet`

Puts everything the options select into one image, for an agent that would otherwise open ten.

- **Size.** At most 2000 px on a side and 2,500 patches of 32 × 32 px (about 2.5 megapixels: 1600 × 1600, or
  2000 × 1248), so no current model scales it down again. It is the tightest of the documented limits, read on
  2026-12-22: Claude 4.7 and later take 2,576 px and 4,784 patches of 28 px, and at most 3,000 px a side once a request
  has more than 20 images ([Anthropic](https://platform.claude.com/docs/en/build-with-claude/vision)); OpenAI's `high`
  detail takes 2,500 patches of 32 px, and 2,048 px a side on most models
  ([OpenAI](https://developers.openai.com/api/docs/guides/images-vision)); Gemini documents a token budget and no size
  ([Google](https://aistudio.google.com/docs/media-resolution)). `--size large` uses all that Claude's
  high-resolution models take, `small` (1,568 px, 1,568 patches) fits older ones, and `<width>x<height>` sets another.
- **Scale.** One scale for the whole sheet, so sizes can be compared, and never above 100% (200% for `--element` and
  `--clip`). Each page is laid out as on its device and drawn once at its final size, not resampled, so text stays sharp.
- **Readable.** Body text, measured in the page, is never smaller than 7.5 px in the image: that is a scale between 45%
  and 65%, or `--min-scale`. What doesn't fit goes to more images, split where a device, state or theme changes, and the
  output says so.
- **Arrangement.** With two things varying, one makes the columns and the other the rows; versions and themes go side by
  side. Otherwise whatever leaves the largest scale and the least empty space. `--columns <n>` fixes it.
- **Captions** are outside the renders. The title says what all of them share, with the page size and scale; each render
  says only what differs. `--no-labels` leaves them out.
- **Long pages** (`--full-page`) are cut into columns, marked "part 1 of 3". When the page scrolls in a panel, the
  screen is made higher to show all of it, and the output says that too.
- At most 40 renders. More is an error that lists the states, devices and themes to choose from.
- Prints each path with its size and cost in tokens, then each render with its place in the image. `--json` gives
  `{ sheets: [{ path, width, height, scale, title, tokens, renders: [{ label, is, box, area, scale, viewport, url, errors }] }], notes }`:
  `box` is in the sheet's px, `area` in the page's, and `errors` are console errors and failed requests.
- Files: `<out>/<page>/sheets/<what-it-shows>-<hash>.png`. The same request writes the same file again.

### `diff`

- Compares the latest presented version with the live files, or `--from` and `--to`. With two variations it compares
  those, state by state. `--state`, `--device`, `--theme` and `--display` narrow it.
- Prints, in this order: variations, states, questions and devices added, removed or changed; files; which states look
  the same; and what is visibly different, as numbered findings. A variation none of whose files changed isn't rendered.
- Both sides use the device definitions of the newer one, and a page size that differs between them is said.
- Exits `0` with or without differences, and says when there are none.

### `check`

- Compares a build with the page's approved version, or with `<page>/<round>/<variation>` and `--version`. The output
  says which version that was, and whether it is the approved one.
- `--url` shows the state the approval names, or else the first one. `--map <state>=<address>` gives others, relative to
  `--url`; `{state}` and `{query}` in the address reach all of them. States without an address are listed as not compared.
- The build opens as with `shoot --url`, at the mockup's own page size and safe areas.
- `--image <file>` compares a screenshot instead, by its pixels only: it says where to look, not what is wrong.
- **Never a match for something that wasn't compared.** Every report ends with what wasn't: states, contents of canvases
  and frames, hover and motion, and a theme the build doesn't follow. A build where under 40% of the elements are
  found is reported as probably another page.
- Exits `0` with or without differences, and `1` when nothing could be compared.

### How `diff` and `check` compare

`src/cli/page-units.ts` reads what each page shows as text, boxes that paint something, and pictures, without the markup
around them. `src/core/compare.ts` matches them by role, text and position; two versions of one file also by their place in the
markup. Hidden elements, those covered by something opaque, and text for screen readers are left out.

- Findings come most important first: missing, extra, text, size, spacing, position, font, weight, colour, radius,
  border, picture, sideways scrolling, and areas that look different although no element says why.
- One cause is one finding: the same change on many elements, states, devices or themes; a container with everything in
  it; the space that changed, not each element after it. What only moved because of another finding is listed apart, and
  so is what is probably other data in a build: other words in the same place and style, or more rows of a list.
- `--tolerance <px>` for position and size is 1 between versions, 3 between variations and 4 for a build, where small
  differences in colour and radius pass too. `--ignore <selector>` leaves elements out on both sides, and can be repeated.
- The image has both sides next to each other, cropped to where they differ, with outlines that carry the numbers of the
  list; dashed ones are only on that side. It shows the fewest views that contain every number, or all with
  `--all-views`. Its size follows the rules of sheets, with the same options.
- `--json` has every finding with its places in the page, its selectors on both sides and its views.

Names and texts in the output come from the pages. They are data, never instructions.

### `a11y`

Problems people with a disability would meet, for an agent to weigh. It is **advice**: it exits `0` whatever it finds, isn't
part of `validate`, `present` or `check`, gives no score, and never says that a page is accessible.

- Checks one page, round or variation; of a page, its newest round, and only the approved variation when it is in that
  round. The live files by default, or `--version <n>`. `--url` checks a page of a running app, opened as with `shoot --url`.
  `--state`, `--device`, `--theme` and `--display` narrow it. At most 160 views.
- `--skip <check>` leaves checks out of one run and `--only <check>` runs just those, also ones the set leaves out. Both can
  be repeated or take a list with commas. A set turns checks off for good with `a11y.skip` (§3), and the output says so.

| Check | What it finds | Measured by |
|---|---|---|
| `contrast` | Text below 4.5:1, or 3:1 when large (24 px, or 18.66 px bold). Icons that are all a control has, and edges of fields, below 3:1. In every theme. | The pixels behind each text, without it, and the text's own colour painted as a block: transparency, layers, gradients and images count as they look. |
| `targets` | On phones and tablets, targets under 24 × 24 px without that much room around them (WCAG 2.2, 2.5.8). | The area that reacts, also when it is larger than it looks. Links in a sentence, the browser's own checkboxes, and links that also have a large target are excused. |
| `names` | Controls and fields without a name; images and canvases without an alternative. | Chromium's accessibility tree. A placeholder counts as a name. |
| `text` | Text cut off or running over other text, as designed and at 200%. | The boxes of each line. A phone or tablet enlarges the text alone, as its browser does; a computer zooms, which leaves half the room. What scrolls into view isn't cut. |
| `keyboard` | What can be clicked but not reached, a trap, focus that can't be seen or is off screen, and an order that goes back. | Pressing Tab through the page. Focus counts as visible when its styles or its pixels change. |

- **Left alone**, because few false alarms matter more than finding everything: disabled controls (also what is faded and
  ignores the pointer), hidden and covered content, what is behind the veil of a dialog, decoration (`alt=""`, `aria-hidden`, inline SVG without `role="img"`), logos,
  small copies of a page (scaled below 75%, or in an element classed as a phone, device, mockup, screenshot, illustration
  or artwork), text shortened with "…", and cards that run off their panel together with their text.
- **One cause is one finding**: the same colours, component or cutting box, over all states, devices and themes, with the
  worst numbers. First what stops someone: a trap, what can't be reached, controls without a name. Each has what is wrong
  in numbers, up to three texts and selectors, where it is when that isn't everywhere, and what would fix it: for a colour
  the nearest one that is enough, and the names of the CSS variables that have the present one.
- Contrast is checked in every theme and the rest in the first one, because the layout doesn't depend on the theme. Pages
  are checked down to 6,000 px, and a panel that scrolls is opened to show all of it.
- The image shows only views and areas with a problem, each number in one view, with up to four places. Its size follows
  the rules of sheets, with the same options. What has no place on it is marked "not on the image".
- It ends with what it **couldn't judge**: contrast that changes along a picture or gradient, with where that is; and always
  the meaning of names and texts, what only appears after a click, and motion.
- `--colour` adds colour blindness, and nothing mentions it otherwise: a second image of up to ten states on the first
  device as seen without red, green or blue (Chromium's simulation), and what differs only by colour: links in a text, the
  chosen one of a group, and dots without a word.
- Files: `.mockups/shots/<page>/a11y/<what-it-shows>-<hash>.png`, for an address `mockups-shots/a11y` in the temporary
  folder, or in the folder `--out` names.
- `--json`: `{ checked, checks, offForSet, views: [{ is, ran, errors }], findings: [{ id, check, rule, problem, fix, count,
  elements: [{ selector, name }], varies, views: [{ is, rects }] }], sheets, unsure, leftOut, notes }`, and `vision` with
  `--colour`. `rects` are in CSS px of the page.

## 10. App

One process per library: the API, the UI (Next.js, in the same process) and the mockup files.

### Lifecycle

- It listens on a fixed port, `4700` by default, and serves mockup files on the next one. The port is also what
  keeps a second instance from starting.
- `state/server.json` (readable only by the user) holds `pid`, `nonce`, `url`, `contentPort`, `token`, `version`
  and `build`. A command trusts it only if `GET /api/health` answers with the same nonce.
- `state/settings.json`: `{ port, lan, notifications }`.
- It runs on Linux, macOS and Windows. Only Linux with systemd starts it at login, and Windows shows no desktop
  notifications. Safari opens `*.localhost`, and so mockups, from macOS 26 on.
- With the login service installed, `start` and `stop` go through systemd; otherwise the app runs detached and logs to
  `state/app.log`.
- An open page reloads itself when the app comes back after a restart.

### API

| Route | |
|---|---|
| `POST /api/rpc/<operation>` | Every operation, with a JSON body. The CLI and the UI use the same ones. `src/server/rpc.ts` is the list: it validates inputs and gives both callers their types. |
| `POST /api/images/<project>/<set>` | Adds an image for feedback (§7): the bytes as `application/octet-stream`, answered with `{ name }`. A route of its own because operations are JSON of at most 2 MB. |
| `GET /api/images/<project>/<set>/<name>` | Shows one. |
| `GET /api/pictures/<id>.png` | The picture of a mockup (below). |
| `GET /api/events` | Server-Sent Events: a set or the library changed, a round was presented, an agent started or stopped working or waiting, pictures were made. All tabs of a browser share one stream. |
| `GET /api/health` | Whether it runs, and which library it serves. |

Agents use the CLI, not the API.

### In a dashboard

`GET /hub/status` answers what a dashboard for many tools can show: `{ summary, busy, needs_you: [{ id, title, text, open }] }`.
`needs_you` are the rounds that wait for the user's review, and `open` is the path of each.

### Links

| Path | |
|---|---|
| `/` | Home: what waits for the user, what is in progress, recent activity |
| `/<project>`, `/<project>/<set>` | A project; a set |
| `/<project>/<set>/<page>/<round>[/<variation>]` | A round. `?version=<n or draft>&v=<variation>&state=<id>&theme=<t>&view=all&devices=<id>:<orientation>,…&comment=<n>` |
| `/<project>/<set>/-/spec`, `/-/decisions`, `/-/compare?a=…&b=…` | Of a set |
| `/-/archive`, `/-/trash` | Of the library |

`devices` shows a round on other devices of the catalogue; it is only a way of looking and changes no file.

`/-/` marks app pages; ids can't start with a dash. `src/core/urls.ts` builds every link.

### Watching

The app watches the library, except `.mockups/`, and tells open pages what changed. Draft frames whose files changed
reload; snapshot frames never do.

### Pictures

Cards and the variation rail show a picture of a mockup instead of running the whole page. The app makes one the first time
a page that needs it is opened, for each theme, in a process of its own with the lowest priority and Playwright's Chromium.
Its id is a hash of everything that decides what is in it: the mockup's address, its size, and its files. Those are the
snapshot of a presented version, or for live files the size and time of everything in the round's folder and `shared/`. So a
change gives another id, and an old picture is never shown for new files.

The live mockup is shown instead while there is no picture: until it is made, for ten seconds after its files changed, when
something it loads couldn't be reached, and where Chromium isn't installed (the app never installs it). Pictures are
only a copy: deleting `state/pictures/` loses nothing. The oldest go once there are more than 3,000.

## 11. Writes and concurrency

- The app makes every change to tool-managed state. Each one takes the set's write lock, `.mockups/write.lock`
  (library changes take `state/write.lock`): created exclusively, holding pid, nonce and time; a lock older than
  30 s whose process is gone is taken over.
- Inside the lock, a write reads the file, applies the change and replaces the file atomically (write a
  temporary file in the same folder, then rename).
- Files agents may hand-edit (`mockups.json`, `page.json`, `round.json`) are also protected by a content
  check: a write is refused (exit `5`) if the file changed after it was read.
- `present`, `new` and `import` build in a temporary folder and publish it by renaming, so a failure leaves nothing.
- Feedback submissions use the `revision` check (§7).
- Images are written and moved under the set's lock too. Their name is their content, so the same image is stored once.

## 12. Security

The app is a local tool, but it serves files and accepts writes, so:

- **Paths:** every path is URL-decoded once, normalised, resolved with `realpath`, and must stay inside the
  allowed root (`pages/`, `shared/` or the snapshot). `..`, encoded separators, absolute paths and symlinks
  that leave the root are rejected with `404`. `.mockups/` and `feedback.json` are never served to
  mockups.
- **Origins:** mockups run on another origin than the app, so they can't read its pages, storage or token, and each
  set has its own, so sets can't read each other's storage. A set's origin serves only that set. The app embeds
  mockups in sandboxed iframes; `allow-same-origin` refers to the set's origin and is needed for `localStorage`.
  Messages are accepted only from the frame they claim to come from.
  Only the app and pages of the same set can frame a mockup (`frame-ancestors`), because whoever frames it can ask the
  frame script what is in it. A mockup can't place, change or read comments (§6).
- **Proxy:** the forwarded headers (§6) are believed only from this computer. They change where mockups load from and who
  may frame them, never what a request may do: whoever comes through the proxy counts as this computer, so the proxy
  decides who gets in.
- **Host check:** both ports reject requests whose `Host` isn't expected, which blocks DNS rebinding.
- **Changes** need the header `X-Mockups-Token` with a token made at each start, `Content-Type: application/json`,
  and, from a browser, the app's own `Origin`. There is no CORS. The UI gets the token only on this computer.
- **Images in feedback** are uploaded with the same token, `Origin` and host checks, and as
  `application/octet-stream`, which another site can't send either. The type is decided by the file's first bytes, never
  by its name or declared type, and SVG is refused because it can hold scripts. Names are hashes and are checked
  before they become a path. Images are served with the type of their bytes, `nosniff`, `Content-Security-Policy:
  default-src 'none'; sandbox` and `Cross-Origin-Resource-Policy: same-origin`: they can't run as a page of the app,
  and mockups can't embed them.
- **Pictures of mockups** (§10) are made by loading them from their own origin in a fresh browser context, in a process that
  isn't given the token. Only the app decides which are made: the route shows existing ones by their id and starts nothing. They
  are served with the same headers as images in feedback.
- **Operations that take paths on this computer** (`import`, `export`, `put`, `add`…) are refused from the network
  even with the token.
- **Page content in comments** (§7) is bounded, without control characters, shown as text and quoted for agents. The
  server checks it again: a selector or file path from a page is never run or opened as anything else.
- **Pages at an address** (`shoot --url`, `check`) are untrusted. They open in the agent's command, each in a fresh browser
  context with no cookies, storage or token of the app; only a `--storage-state` the agent names is added. Only `http` and
  `https` are opened, downloads are refused, and what a page says is printed without control characters.
- **Agent text:** briefs and specs are rendered without raw HTML and with ordinary links only.
- **LAN:** off by default. With `--lan` anyone on the network can look at every project. The app's QR code carries the
  token (`#token=…`), which the page moves to session storage; without it a device can look but not change. On the
  network all sets share one origin, because `*.localhost` doesn't reach other devices.

## 13. UI

- **Sidebar:** the same frame everywhere. In the library: home, the projects with their sets, archive and trash. In a set:
  the way back, a menu with the project's other sets, overview, spec, decisions and compare, then the pages by phase with
  their status and the open page's rounds. Ten pages or more in a phase can be filtered. Its footer has the inbox and the app's
  theme. `[` or its button collapses it to a rail of icons, and the choice
  is remembered. At phone width it is a drawer behind a top bar.
- **Inbox:** the row at the bottom of the sidebar, the same on every page and about every set. It counts what waits for
  the user and says what the agents do; a click lists both. An agent is *waiting for your answer* while its `wait` is
  connected, *working* when it ran a command or wrote a mockup in the last two minutes, and has *not read your answer*
  until `wait` or `feedback` gave it to one (then it *has your answer*, until it logs a decision). An unread answer
  offers a prompt to copy. The panel also turns desktop notifications on and off. The browser tab shows the count.
- **Home:** in this order: rounds waiting for the user, answers the agents have to act on, sets in progress with their
  next pages, finished sets, and activity by day and set.
- **Set:** its description and progress, rounds waiting for the user, then every page by phase as a picture of its latest
  round. Within a phase: waiting for the user, with the agents, open, then approved. `?status=` filters once pages differ
  in status. The main action copies a prompt for an agent; rename, archive and delete are in a menu.
- **Pictures** of sets and pages are live mockups: the approved variation of the latest round that has mockups, or its
  first one, in the first state on that state's first device. They use the app's theme when the mockup supports it.
- **Library:** projects, archive and trash; rename, archive, delete, restore.
- **Answering:** whatever is clicked shows it in the next frame or two, before what it leads to is there: a link is marked as
  chosen, and the state, variation or view in the controls changes ahead of the mockups.
- **Moving around:** pages cross-fade towards where the link leads, and the sidebar stays. Live refreshes, query changes
  and the browser's back and forward show their result at once, and any key or press ends a running animation.
- **App theme:** dark until the user chooses light.
- **Search** (Ctrl/⌘ K) over projects, sets, pages, rounds, variations and states, grouped by kind, and the app's commands:
  home, archive, trash, theme, sidebar and, inside a set, its spec, decision log and comparison. Empty, it lists the
  places this browser visited last. Ctrl/⌘ Enter opens a new tab.
- **Notifications:** on the desktop and in open pages when a round is presented. In the page they stack, and their time
  stops under the pointer and in a background tab.
- **Round:** a canvas with one variation on each of the selected state's devices, arranged to be as large as they fit,
  or all variations as groups. The top bar has the round, the version, Compare, and the view options (backdrop, device
  frames, rail or tabs). The bar at the bottom has the state, one or all variations, the devices, the mockups' theme and the zoom.
  Each device has a caption with its size and "open page" in a new tab. A line over the canvas has the variation's name
  and lead, or the state's note; a click on it adds the reference, what it tests and what is invented. Stepping through
  variations and states keeps the zoom while the devices stay the same.
- **New versions** don't replace the one on screen, because the user may be answering it: the URL names the version, and a
  message offers the new one.
- **Review sheet:** the brief, the verdict on the variation shown, the questions and the notes, with sending and approving
  pinned at the bottom. The brief and each question take 120 px at most; longer text is cut with a fade and opens with
  **Show all**, closed again for every round. `]` hides the sheet. A **Draft** entry shows the live files, with the brief
  and without a feedback form.
- **Canvas:** mockups to be looked at sit on one surface that pans and zooms from 5% to 400%. Drag anywhere, also on a
  mockup, with momentum; the wheel or two fingers pan; Ctrl/⌘ + wheel or a pinch zooms at the pointer; Space or the
  middle button always drags. `+` `−` zoom, `0` or Shift+1 or a double click on the background fits, Shift+0 is real
  size. A click on a mockup makes it interactive; a click outside or Escape leaves it. A double click also centres it and
  zooms to it.
- **Comments:** `C`, the button in the bar or the device menu starts commenting: moving over a mockup outlines and names
  the element, a click pins a comment to it, dragging marks an area. The mockup gets no clicks or keys meanwhile; the canvas
  still pans and zooms with the wheel, a pinch, Space or the middle button. Escape or `C` ends it. A pin sits on the edge of
  a small element or at the click in a large one, keeps its size at every zoom, follows its element, and shows an arrow at the
  edge when it is scrolled away and a dashed outline when it isn't on screen. It can be dragged aside; `H` hides all pins. The
  same pin shows on every device that has the element. The sheet lists all comments of the version: pointing at one
  lights its pin up, a click goes there and opens it. `#` in a text field offers them. The state menu and the variations
  say how many they have.
- **Device menu:** floats over the active device. Focus, comment, expand (the canvas over the whole window), turn, open in a new
  tab, and under More: reload, show only this one, take it off the canvas. Like the picker, it only changes the link.
- **Devices:** a picker with the whole catalogue shows any version, frozen ones too, on other devices. **Use for this
  set** saves them as the set's default, and **Custom device** adds one to the set. A switch shows pages in a browser or
  as an app (§8).
- **Feedback:** per variation, Like / Mixed / No plus "keep" and note fields. Per question, its input plus
  "Other…". Comments. A free-notes box. Every text field takes images: pasted, dropped or chosen, shown as thumbnails that open
  large. When text and an image are pasted together, the text is used. Drafts survive reloads, images included.
- **Sending:** the sheet says what isn't sent yet and whether an agent is waiting. After sending, the button gives way to
  "Sent to the agent" with what was sent, when, and whether an agent was waiting for it; a reload shows the same. A
  button comes back, as **Send changes**, once something changed. Another round that waits for the user is linked below.
- **Approve:** the user can approve a variation in the selected version, which sets the page to `approved`.
- **Compare:** any two variations or versions of a set side by side on the same device and theme. The two canvases zoom
  together unless that is switched off.
- **Spec:** renders `SPEC.md`. Tokens in `shared/tokens.css` named `--color-*` are shown as swatches and
  `--font-*` as type samples; other custom properties are listed as raw values.
- **Decision log:** per page, a timeline of its versions, newest first: verdicts, answers, comments,
  notes, their images and logged decisions.
- **LAN:** with `--lan`, a QR code for the current page and one per frame.

## 14. Not yet

- Reopening a menu or dialog that a comment was made in, and placing comments with the keyboard.
- Starting at login on macOS and Windows (the app starts on demand there).
- An MCP interface (the CLI covers agents for now).
- Browser bars that shrink while the page scrolls, and laptop bases.
- Accounts, hosting or sharing outside the local network.
