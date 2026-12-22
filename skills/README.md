# Skills

Skills teach an agent how to do a kind of work. These belong to mockups, and change together with its commands.

| Skill | What the agent learns |
|---|---|
| [design-rounds](design-rounds/SKILL.md) | To design or redesign an interface with you: interview, explore very different directions, agree on a look, then design and build page by page |

For a redesign that takes several sessions, design-rounds works together with `initiative-handoff`, from
[Dauwt/skills](https://github.com/Dauwt/skills).

## Install

**With the [skills](https://github.com/vercel-labs/skills) installer**, which knows where most agents keep them:

```sh
npx skills add Dauwt/mockups
```

**By hand.** Copy the folder `design-rounds` to where your agent looks for skills. For Claude Code that is
`~/.claude/skills/`. The folder also comes with the installed app, in the version that matches it:
`<npm root -g>/@dauwt/mockups/skills/`.

Then ask for it by name: "Use design-rounds to explore a new look for the settings page."

## How it is organized

`SKILL.md` has the process and the rules, and is all an agent reads at first. Each stage has a file in `references/`,
read when the work gets there.
