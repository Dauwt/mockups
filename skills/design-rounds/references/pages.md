# Pages

## Write the look down first

From the approved mockup and the logged decisions, write two files in the set:

- **`SPEC.md`:** the approved version it comes from, who it is for, five or six principles the answers established, layout per
  device, colour, type, shape, motion, components and how they behave, rules for copy, and what is still open.
- **`shared/tokens.css`:** colours as `--color-*` and fonts as `--font-*`, light in `:root` and dark in
  `:root[data-theme="dark"]`. Every later mockup links it.

Ask the user to read the spec in the app before you treat it as settled. Update it after each approved page, and tell them
when a page changes the look itself.

## Then one page at a time

Ask which is next. Suggest the order people meet them.

1. **Learn the page:** its code, data, features and states, and any design notes. Ask the user what people do there most,
   never use, or miss. Ask before you drop a feature.
2. **Run its [rounds](rounds.md)**, with `--phase pages`. The first variations share the approved look and differ in structure:
   navigation, order, what is shown and how detail opens. They aren't tweaks of the old page.
3. **Cover the hard states:** empty, long content, loading, errors, detail open.
4. **Lay out each device for itself.** A phone often needs another shape, not a narrower copy.

When the user can't picture a part, build it instead of describing it. After approval, ask whether to design the next page or
to start building.
