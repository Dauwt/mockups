# mockups: design language "K · Estúdio", second edition

Status: **proposed** 2026-12-22, being built on `feat/ui-redesign`; the owner reviews it running. It revises the first
edition, approved 2026-12-12, which the owner found heavy, hard to read and generic in use. The structure of that edition stays: sidebar, stage, review sheet.
Tokens: `web/app/styles/tokens.css`, the only place they are defined.

## Who it is for

- **One reviewer at a desktop browser**, judging an agent's mockups and answering its questions. Laptops count;
  phones and tablets only have to work.
- **Agents**, which only write files. The app must make their work look its best and make answers easy to give.

## Principles

1. **The work is the only colour on screen.** The app is neutral grey. Gradients, glows, grain and frosted glass are
   gone: they competed with the mockups.
2. **Show, don't list.** Wherever a page, set or variation is offered, its picture is the biggest thing.
3. **One quiet hierarchy.** Size and weight first, then grey level. Boxes, borders and tints only when those fail.
4. **Say what needs the user.** Orange means "this is yours to do" or "this is selected". Nothing else is orange.
5. **Everything moves like one object.** Things answer at once, keep their momentum and settle softly.
6. **Remember choices.** Sidebar, sheet, switcher, backdrop and themes stay as they were left.

## Colour

Dark is the default; light is equally finished. Neutrals are truly neutral, with no beige.

- **Surfaces**, back to front: `bg` (the window, sidebar and canvas), `surface` (content), `raised` (menus, toolbars, dialogs).
  Controls sit on a surface with `fill`, `fill-hover`, `fill-active`.
- **Text:** `ink`, `muted` for secondary text, `faint` for the least important. Body text never uses `faint`.
- **Accent** `#f27a4b` dark, `#c94a1c` light: the primary action, the selection ring, what waits for the user.
- **Meaning:** `ok`, `warn`, `info`, `bad`, each with a soft `-bg`. For status marks and verdicts only.
- **Never colour alone.** Some people can't tell these colours apart, so every state also differs in shape, weight, icon or word.
- **Lines** (`line`) separate areas that touch. Shadows are only for things that float.
- **Canvas backdrops:** match theme (default), white, mist, slate, black. All flat.

## Type

Inter everywhere. 13 px body, 12 px secondary, 11 px smallest, 15 px section titles, 26 px page titles. Titles are
semibold and slightly tight. Sentence case; no uppercase labels. Numbers that change use tabular figures.

## Shape

Controls are 30 px high with 7 px corners; cards, panels and menus have 12 px corners. No pills except counts and dots.

## Components

All shared pieces live in `web/components/ui/`. Use them; a second version of one is a bug.

| Component | For |
|---|---|
| `Icon` | Every icon. Never a character such as ☾ or ↗ |
| `Button`, `ButtonLink`, `IconButton` | Actions. One `primary` at most per view |
| `Segmented` | Two to four options worth seeing at once |
| `Popover`, `Menu`, `MenuItem` | Longer choices and secondary actions |
| `Tooltip` | Names icon buttons, with the shortcut |
| `useToast()` (`components/toast.tsx`) | The result of an action, or news from elsewhere, with at most one action |
| `PageTransition`, `Morph` | How a page becomes the next, and a preview the screen it opens |
| `useDialogs()` | Confirming and asking for a name; never the browser's own dialogs |
| `Clamp` | Text that may take 120 px at most, with "Show all" when it is longer |
| `ImageStrip` | The images in feedback: small pictures, and one large on a click |
| `Pin`, `CommentList` (`components/comments/`) | A numbered comment, on a mockup and in the sheet. Neutral at rest, orange when selected |
| `StatusMark`, `StatusLabel`, `Count`, `LiveDot` | Page status, what waits, what is live |
| `PageHeader`, `SectionTitle`, `EmptyState` | The frame of ordinary pages |
| `Canvas`, `CanvasFrame` (`components/canvas/`) | Every place where mockups are shown to be looked at |

Status is a small mark that fills up (exploring, converging, approved, implemented), with its word where there is room.

## Motion

- `t-fast` 120 ms for hovers and presses; `t-base` 200 ms for things that open; `t-slow` 340 ms for panels and pages.
- `ease` for changes in place, `ease-out` for things that arrive.
- Only opacity and transform move, except the sidebar and sheet widths, the height of a `Clamp`, the thumb of a
  `Segmented` and the check that is drawn when feedback was sent.
- Going deeper, a page arrives from the right; going back, from the left; between neighbours, from just below.
- The theme changes as one cross-fade of the whole window.
- Panels grow out of their button. Menus only fade in, so their rows are in place from the first frame.
- Motion shows where something came from or went. Nothing loops except a live dot.
- All of it respects `prefers-reduced-motion`.

## Keyboard

← → variation · ↑ ↓ state · 1 2 3 verdict · A overview · [ sidebar · ] sheet · T mockup theme · B backdrop ·
C comment · H hide pins · + − zoom · 0 fit · Space drag · Ctrl/⌘ K search.
