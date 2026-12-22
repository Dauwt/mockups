---
name: design-rounds
description: Use when the user says "design rounds", or wants to find a new look, redesign an app or pages, or explore UI options before building. Not for small UI fixes.
license: MIT
compatibility: Needs the mockups app (github.com/Dauwt/mockups) and Node 22.18 or newer, on Linux, macOS or Windows.
---

# Design in rounds

The user finds out what they want by reacting to designs. So you work in a loop: build several HTML mockups, present them,
read the answer, build the next round. The `mockups` app frames them on real devices, collects verdicts and comments, and
hands them back to you.

Run `mockups help` once before you start. It explains every command, so this skill only says when to use which.

## Stages

Read a stage's file when you reach it.

1. **[Set up](references/setup.md):** find or create the mockup set, settle the devices.
2. **[Vision](references/vision.md):** study the product, then interview until you understand what the user wants.
3. **Look:** [rounds](references/rounds.md) on one key screen until the user approves a design language.
4. **[Pages](references/pages.md):** write the approved look down, then design each page through its own rounds.
5. **[Implement](references/implement.md):** build the approved pages and compare them with their mockups.

Continuing earlier work? Run `mockups inbox` and `mockups context`, then go to the stage they show.

## Rules

- **The user decides.** Silence or a default isn't approval. Approval is the user saying so, or pressing Approve.
- **Explore before you converge.** Early mockups differ in idea and structure, not in colour. The current UI's rules don't
  bind them unless the user wants to keep them.
- **Stay real.** Use the product's own content, terms and icons, and flag everything you invent.
- **Look before you present.** See every state on every device yourself, and fix what is broken or cramped.
- **Answer everything.** Act on each comment and log what you decided. Until then the user sees that nobody has.
- **The library is the user's.** Never stop the app, or archive or delete a set, unless they ask.
