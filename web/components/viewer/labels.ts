import type { ResolvedState, ResolvedVariation, Theme } from "@core/schema.ts";

/** "A · Chat first" → ["A", "Chat first"] */
export function splitLabel(v: ResolvedVariation): [letter: string, name: string] {
  const [letter, ...name] = v.label.split(" · ");
  return name.length ? [letter!, name.join(" · ")] : [v.id.slice(0, 1).toUpperCase(), v.label];
}

/** The chosen theme, or the only one the state has. */
export const themeFor = (state: ResolvedState, theme: Theme): Theme => (state.themes.includes(theme) ? theme : state.themes[0]!);
