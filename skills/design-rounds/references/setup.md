# Set up

If `mockups --version` fails or is older than 1.0, ask the user, then follow
[INSTALL.md](https://github.com/Dauwt/mockups/blob/main/INSTALL.md).

## The mockup set

A project is a codebase, recognized by its git remote. A mockup set is one design effort in it. Run `mockups list` first:

- **The work belongs to a set that exists**, such as another page of the same product: `mockups use` it.
- **It is a separate effort:** create one with `mockups new` once you know the devices, and give the user its link.
- **The repo has an older `design/mockups/` folder:** `mockups import` it.

Files live in the user's library, not in the repo. `mockups path` prints where, and you write there directly. If your
sandbox can't, write elsewhere and copy in with `mockups add --file` and `mockups put`. Export a set to the repo only when
the user asks. When another agent works in the same worktree, pass `--set` on every command.

## Devices

Ask which devices the product's users have, and how they hold them. Phones are usually portrait, tablets both, computers
landscape. `mockups device list` has the common ones. For one it lacks, look up the real numbers and add it with its
sources. [CONTRACT.md §8](https://github.com/Dauwt/mockups/blob/main/docs/CONTRACT.md#8-devices) has the format.

Mockups are shown in a browser by default, so a page gets less than the whole screen: 402×714 on an iPhone 17, not 402×874.
For an installed or native app, use `mockups set --display app`. Ask when it isn't clear.
