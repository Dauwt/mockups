# The UI — Next.js

Next.js 16 differs from older versions in APIs and conventions. Before writing
code that uses one you have not checked, read the matching guide in
`node_modules/next/dist/docs/` at the repository root.

- **The app starts Next.js, not `next`.** `src/server/ui.ts` runs it inside the
  app's process. `next dev` and `next start` do not work on their own; use
  `npm run dev` from the root.
- **Server components read the hub directly** through `lib/hub.ts`. Client
  components call operations with `useRpc()`. Do not add route handlers or server
  actions; add an operation in `src/server/rpc.ts`.
- **Import only types from `src/server/`.** The modules of `src/` whose code also
  runs here have no Node imports: `src/core/urls.ts`, `display.ts` (the size a page
  has on a device), `image.ts` (images in feedback), `custom-device.ts` and `slug.ts`.
- **Live updates are automatic.** `lib/client.tsx` refreshes the page when its set
  changes. Do not poll.
- **What is on screen lives in the URL**, so every link is exact. Use `useQuery()`.
  Preferences live in the settings cookie, so the server renders them right the
  first time.
- **Use `NavLink`** for links inside the app, and `useNavigate()` from code: they preload and animate the page change.
  `router.push()` and `router.replace()` don't animate. To turn a preview into the screen it opens, wrap both in `Morph`
  (`components/ui/page-transition.tsx` has the rules).
- **Mockups only ever load in sandboxed iframes** from their own origin, through `MockupIframe`, which keeps them out of the browser's history. Previews go through `MiniFrame`, which shows a picture when there is one. Agent text
  goes through `lib/markdown.ts`.
- **Speed is a feature.** A click shows something in the next frame or two, and nothing that moves is laid out on every frame:
  - Animate `transform`, `translate`, `scale`, `opacity` and `clip-path`, never a width, height or margin. What stands beside the
    side panels gets `data-glide`, so it travels with them (`components/ui/slide.ts`).
  - When a change takes a while to draw, show the choice first with `useAhead()`.
  - Read one preference with `useSetting("…")`; the component then renders only for that one.
  - Measure before and after: `scripts/bench.mjs`, on the built app. Its header explains the columns and its budgets.
    `--headed` is closest to what a user sees. `node scripts/bench.mjs --url http://localhost:<port> --set <project>/<set> --round <page>/<round>`.
- **Browser behaviour** that tests can't see (history, several tabs) is checked by `scripts/check-ui.mjs`, in both browsers.
- **Shared pieces come first.** `components/ui/` has the buttons, menus, dialogs, icons, status marks and page headers,
  and `components/canvas/` the pan-and-zoom surface. Something used in two places becomes a component there; a second
  version of one is a bug. No icon characters in text, no `confirm()` or `prompt()`.
- **Styles** are CSS Modules next to their component, built only on the tokens in `app/styles/tokens.css`. `app/styles/`
  otherwise holds only what is truly global. Never write a raw colour, duration or radius when a token exists.
- **Styles load in another order in the built app.** A component that restyles a shared one must win by specificity, not
  by order; shared defaults meant to be replaced go in `:where()`.
- **Check** the built app in Firefox and Chromium, dark (the default) and light, a narrow laptop (1280 px) and phone width. Read `../design/mockups/SPEC.md`
  before a visual change.
