/** What the canvas looks like behind the mockups. Flat, so it never competes with them. */
export const BACKDROPS = {
  auto: { name: "Match theme", color: null, light: null },
  white: { name: "White", color: "#ffffff", light: true },
  mist: { name: "Mist", color: "#dfe2e6", light: true },
  slate: { name: "Slate", color: "#3a3f47", light: false },
  black: { name: "Black", color: "#000000", light: false },
} as const;
export type Backdrop = keyof typeof BACKDROPS;

export interface Settings {
  sidebarOpen: boolean;
  /** Projects folded in the library's sidebar. */
  foldedProjects: string[];
  sheetOpen: boolean;
  switcher: "rail" | "tabs";
  backdrop: Backdrop;
  chrome: boolean;
  /** `null`: the set's default theme for mockups. */
  theme: "light" | "dark" | null;
  /** `null`: the set's own way of showing pages. */
  display: "browser" | "app" | null;
  ui: "light" | "dark";
}

export const SETTINGS_COOKIE = "mockups-settings";
const DEFAULTS: Settings = { sidebarOpen: true, foldedProjects: [], sheetOpen: true, switcher: "rail", backdrop: "auto", chrome: true, theme: null, display: null, ui: "dark" };

/** The settings among a page's cookies, or undefined without any. */
export function cookieOf(cookies: string): string | undefined {
  const pair = cookies.split("; ").find((c) => c.startsWith(`${SETTINGS_COOKIE}=`));
  try {
    return pair && decodeURIComponent(pair.slice(SETTINGS_COOKIE.length + 1));
  } catch {
    return undefined;
  }
}

export function readSettings(cookie: string | undefined): Settings {
  try {
    const value = { ...DEFAULTS, ...(JSON.parse(cookie ?? "{}") as Partial<Settings>) };
    return { ...value, backdrop: value.backdrop in BACKDROPS ? value.backdrop : DEFAULTS.backdrop, ui: value.ui === "light" ? "light" : "dark", foldedProjects: Array.isArray(value.foldedProjects) ? value.foldedProjects : [] };
  } catch {
    return DEFAULTS;
  }
}
