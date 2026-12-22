# Implement

Build only approved pages, from the frozen version the user approved:
`<mockups path>/.mockups/snapshots/<page>/<round>/v<N>/`.

## Plan

- **One or two pages:** build them directly.
- **A redesign of many pages** takes several sessions. Use the `initiative-handoff` skill to plan it and hand it over between
  agents. If it isn't installed, offer it to the user: `npx skills add Dauwt/skills --skill initiative-handoff`. A good order
  is tokens and fonts, shell and navigation, pages as people meet them, cleanup.

Find where the current look lives, such as theme files, fonts, components and design guidelines. Replace it, so the project
doesn't end up with two systems.

## Build

Bring `shared/tokens.css` into the project's theme first, then build each page. Where the mockup and `SPEC.md` disagree, the
mockup wins: correct the spec and tell the user. Invented data is a feature request, so build it only if it is in scope, and
say what you leave out. Follow the project's own instructions and run its checks.

## Compare

`mockups check <page> --url <address>` lists how the build differs from the approved version, most important first. Give the
other states their own address with `--map`.

- Fix the list from the top. If you leave a difference on purpose, tell the user which and why.
- Differences it calls probably other data are fine when only names and numbers differ.
- Check by hand what it lists as not compared, and hover and motion.

Show the user the result and ask whether it matches. Then mark the page `implemented`. If a later change needs new options,
run another round on that page.
