/**
 * The browser behind `shoot`, `diff`, `check` and `validate --browser` (CONTRACT.md §9). It runs in the agent's own
 * command: pages open in fresh contexts that know nothing about the app, so what they load can't reach its token.
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { availableParallelism, freemem } from "node:os";
import { dirname, join } from "node:path";
import type { Browser, BrowserContext, CDPSession, Page } from "playwright-core";
import type { PageUnits } from "../core/compare.ts";
import { MockupsError, notFoundError } from "../core/errors.ts";
import type { Insets, Theme } from "../core/schema.ts";
import { pageUnits } from "./page-units.ts";

const require = createRequire(import.meta.url);

/** Installs Playwright's Chromium (`mockups setup`). */
export async function installChromium(log: (s: string) => void = (s) => process.stderr.write(s)): Promise<void> {
  const cli = join(dirname(require.resolve("playwright-core/package.json")), "cli.js");
  log("Installing Chromium for mockups (first use only)…\n");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [cli, "install", "chromium"], { stdio: ["ignore", 2, 2] /* stdout is for results */ });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new MockupsError(1, "Installing Chromium failed", ["Check the network connection, then run `mockups setup`.", "On Linux, missing system libraries can be installed with `npx playwright install-deps chromium`."])),
    );
  });
}

/** Letters go where the layout puts them, as on phones and tablets, instead of on whole pixels; small text stays evenly spaced. */
const LAUNCH = { args: ["--font-render-hinting=none"] };

/** Installs the browser when it is missing, unless told not to. */
export async function launchBrowser({ install = true } = {}): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  try {
    return await chromium.launch(LAUNCH);
  } catch (err) {
    const message = (err as Error).message;
    if (install && /Executable doesn't exist|browserType\.launch: .*not found|please run the following command/i.test(message)) {
      await installChromium();
      return chromium.launch(LAUNCH);
    }
    if (/shared libraries|libnss|libatk|error while loading/i.test(message)) {
      throw new MockupsError(1, "Chromium can't start: system libraries are missing", ["Run `npx playwright install-deps chromium` (needs sudo)."]);
    }
    throw err;
  }
}

/** A page to open, at the size it has on a device. */
export interface View {
  url: string;
  width: number;
  height: number;
  dpr: number;
  /** An address outside the app: it gets the theme and safe areas from the browser, not from its URL. */
  external?: { theme: Theme; safeArea: Insets; waitFor?: string | undefined; storageState?: string | undefined };
  /** Part of the page to look at instead of all of it. */
  root?: string;
  /** A phone's or tablet's browser, which can enlarge only the text. */
  mobile?: boolean;
  /** Puts the page in the condition to look at, such as scrolled. It runs again when the page is opened again. */
  prepare?: (page: Page) => Promise<void>;
}

export interface OpenPage {
  page: Page;
  context: BrowserContext;
  errors: string[];
  failed: string[];
  /** Viewport the page really got, and how wide its content is. */
  size: { w: number; h: number; sw: number };
  /** Where an external page ended up, when it isn't where it was asked to go. */
  landed?: string;
}

/** Webfonts from Google, which most mockups use: asked for once per command instead of once per page. */
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const fonts = new Map<string, Promise<{ status: number; headers: Record<string, string>; body: Buffer } | null>>();
async function shareFonts(context: BrowserContext): Promise<void> {
  await context.route(FONTS, async (route) => {
    const url = route.request().url();
    if (!fonts.has(url)) {
      fonts.set(url, route.fetch({ timeout: 10_000, maxRetries: 2 }).then(async (r) => ({ status: r.status(), headers: r.headers(), body: await r.body() }), () => null));
    }
    const font = await fonts.get(url)!;
    if (font) return route.fulfill(font).catch(() => undefined);
    fonts.delete(url);
    return route.abort("failed").catch(() => undefined);
  });
}

/** Context whose page learns when the mockup calls mockups.ready(). */
async function newContext(browser: Browser, view: View): Promise<BrowserContext> {
  const { external } = view;
  const context = await browser.newContext({
    viewport: { width: view.width, height: view.height },
    deviceScaleFactor: view.dpr,
    hasTouch: true,
    ...(view.mobile ? { isMobile: true } : {}),
    acceptDownloads: false,
    ...(external ? { colorScheme: external.theme } : {}),
    ...(external?.storageState ? { storageState: external.storageState } : {}),
  });
  await shareFonts(context);
  if (external) return context;
  await context.addInitScript(() => {
    const w = window as unknown as { __mkReady?: boolean; mockups?: { ready?: () => void } };
    let api: { ready?: () => void } | undefined;
    Object.defineProperty(window, "mockups", {
      configurable: true,
      get: () => api,
      set: (value: { ready?: () => void }) => {
        const original = value.ready?.bind(value);
        value.ready = () => {
          w.__mkReady = true;
          original?.();
        };
        api = value;
      },
    });
  });
  return context;
}

/** Opens a page and waits until it has its fonts and images, and has said it is ready when it says so itself. */
export async function openPage(browser: Browser, view: View, waitReady = true): Promise<OpenPage> {
  const context = await newContext(browser, view);
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    const failed: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" && !/^Failed to load resource/.test(m.text())) errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("requestfailed", (r) => {
      const why = r.failure()?.errorText ?? "failed";
      if (!view.external || why !== "net::ERR_ABORTED") failed.push(`${r.url()} (${why})`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400) failed.push(`${r.url()} (${r.status()})`);
    });
    const { external } = view;
    if (external && Object.values(external.safeArea).some(Boolean)) {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: external.safeArea } as never).catch(() => errors.push("This Chromium can't simulate safe areas, so env(safe-area-inset-*) is 0"));
    }
    try {
      await page.goto(view.url, { waitUntil: "load", timeout: 30_000 });
    } catch (err) {
      if (!external) throw err;
      const [reason = ""] = /net::\S+|Timeout \d+ms/.exec((err as Error).message) ?? [(err as Error).message];
      throw new MockupsError(1, `Can't open ${view.url}: ${reason}`, ["Is the app running at that address?"]);
    }
    if (external?.waitFor) {
      await page.locator(external.waitFor).first().waitFor({ timeout: 15_000 }).catch(() => {
        throw new MockupsError(3, `Nothing matching ${external.waitFor} appeared on ${page.url()} within 15 s`);
      });
    } else if (external) await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => undefined);
    const settled = page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].filter((i) => !i.complete && i.loading !== "lazy").map((i) => new Promise((r) => { i.onload = i.onerror = r; })),
      );
      return true;
    });
    // A server that never answers must not hold up the rest.
    if (!(await within(SETTLE_MS, settled))) errors.push(`Fonts or images were still loading after ${SETTLE_MS / 1000} s`);
    const manual = !external && (await page.evaluate(() => document.documentElement.getAttribute("data-mockups-ready") === "manual"));
    if (waitReady && manual) {
      // The page declared <html data-mockups-ready="manual">: wait for mockups.ready(), at most 5 s.
      await page.waitForFunction(() => (window as unknown as { __mkReady?: boolean }).__mkReady === true, undefined, { timeout: 5000 }).catch(() => undefined);
    }
    const size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth }));
    const place = (url: string) => new URL(url).origin + new URL(url).pathname.replace(/\/$/, "");
    return { page, context, errors, failed, size, ...(external && place(page.url()) !== place(view.url) ? { landed: page.url() } : {}) };
  } catch (err) {
    await context.close();
    throw err;
  }
}

const SETTLE_MS = 8000;
/** What a promise gives, or null when it takes longer. */
export async function within<T>(ms: number, promise: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)))]);
  } finally {
    clearTimeout(timer);
    promise.catch(() => undefined);
  }
}

/** Runs jobs side by side, in order of the list, as many as this computer does well. */
export async function pooled<T, R>(items: readonly T[], run: (item: T, index: number) => Promise<R>, limit = Math.min(10, Math.max(3, availableParallelism() - 2))): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let stopped = false;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (!stopped && next < items.length) {
        const i = next++;
        try {
          results[i] = await run(items[i]!, i);
        } catch (err) {
          stopped = true;
          throw err;
        }
      }
    }),
  );
  return results;
}

/** Pages that can stay open between measuring and capturing, which saves opening them twice. Each takes about 100 MB. */
export const canStayOpen = (): number => Math.min(80, Math.max(8, Math.floor(freemem() / 2 / 100e6)));

export interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Measured {
  /** The whole page, and the size most of its text has. */
  width: number;
  height: number;
  bodyText: number;
}

/** A page kept open between measuring it and capturing it, and opened again when too many were. */
export class Render {
  readonly view: View;
  readonly #browser: Browser;
  #open: { at: OpenPage; cdp: CDPSession } | null = null;
  errors: string[] = [];
  landed: string | undefined;
  /** Height given to a page whose content scrolls in a panel, to show all of it. */
  #tall = 0;
  #last: Promise<unknown> = Promise.resolve();

  constructor(browser: Browser, view: View) {
    this.#browser = browser;
    this.view = view;
  }

  async #get() {
    if (this.#open) return this.#open;
    let at = await openPage(this.#browser, this.view);
    // A font or stylesheet lost to a hiccup of the network would look like a change of design.
    if (at.failed.some((f) => /\(net::ERR_(?!ABORTED|FAILED|BLOCKED|CONNECTION_REFUSED|NAME_NOT_RESOLVED)/.test(f))) {
      await at.context.close();
      at = await openPage(this.#browser, this.view);
    }
    if (this.view.root) await at.page.locator(this.view.root).waitFor({ timeout: 15_000 });
    // An entrance caught half way, or a blinking caret, would differ from one run to the next.
    await at.page.evaluate(async () => {
      const still = new CSSStyleSheet();
      still.replaceSync("*,*::before,*::after{caret-color:transparent!important;transition:none!important}");
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
      for (const a of document.getAnimations()) {
        try {
          a.finish();
        } catch {
          a.cancel();
        }
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    const { errors, failed } = at;
    // A mobile browser zooms out to show content wider than the screen; the layout still has the screen's width.
    const size = this.view.mobile ? { w: await at.page.evaluate(() => document.documentElement.clientWidth), h: this.view.height } : at.size;
    if (size.w !== this.view.width || size.h !== this.view.height) {
      await at.context.close();
      throw new MockupsError(1, `Rendered viewport ${size.w}×${size.h} doesn't match ${this.view.width}×${this.view.height}`);
    }
    this.errors = [...new Set([...errors.map((e) => `console: ${e}`), ...failed.map((f) => `request: ${f}`)].map((e) => e.replace(/\s+/g, " ").replace(/\p{C}/gu, "")))];
    this.landed = at.landed;
    if (this.#tall) await this.#stretch(at.page);
    await this.view.prepare?.(at.page);
    return (this.#open = { at, cdp: await at.context.newCDPSession(at.page) });
  }

  /** The page itself, for checks that ask it more than what is below. */
  async page(): Promise<{ page: Page; cdp: CDPSession }> {
    const { at, cdp } = await this.#get();
    return { page: at.page, cdp };
  }

  async measure(): Promise<Measured> {
    const { at } = await this.#get();
    return at.page.evaluate(() => {
      const sizes = new Map<number, number>();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(), n = 0; node && n < 4000; node = walker.nextNode(), n++) {
        const length = node.textContent!.trim().length;
        const el = node.parentElement;
        if (!length || !el?.getClientRects().length) continue;
        const size = parseFloat(getComputedStyle(el).fontSize);
        sizes.set(size, (sizes.get(size) ?? 0) + length);
      }
      const bodyText = [...sizes].sort((p, q) => q[1] - p[1])[0]?.[0] ?? 16;
      return { width: document.documentElement.clientWidth, height: Math.max(document.documentElement.scrollHeight, innerHeight), bodyText };
    });
  }

  async #stretch(page: Page) {
    await page.setViewportSize({ width: this.view.width, height: this.#tall });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }

  /** Makes the screen as high as the content of the panel that scrolls, when the page itself doesn't. Returns the new height. */
  async showPanel(max: number): Promise<number | null> {
    const { at } = await this.#get();
    const hidden = await at.page.evaluate(() => {
      const panels = [...document.querySelectorAll("body *")].filter((el) => el.scrollHeight > el.clientHeight + 4 && el.clientWidth > innerWidth / 2 && el.clientHeight > innerHeight / 3 && /auto|scroll/.test(getComputedStyle(el).overflowY));
      return Math.max(0, ...panels.map((el) => el.scrollHeight - el.clientHeight));
    });
    if (!hidden) return null;
    this.#tall = Math.min(max, this.view.height + hidden);
    await this.#stretch(at.page);
    return this.#tall;
  }

  units(ignore: string[]): Promise<PageUnits> {
    return this.#get().then(({ at }) => at.page.evaluate(pageUnits, ignore)).catch((err: Error) => {
      if (/not a valid selector/.test(err.message)) throw new MockupsError(1, "--ignore has a selector that isn't valid", [/'[^']+' is not a valid selector/.exec(err.message)?.[0] ?? ""]);
      throw err;
    });
  }

  /** The place of the first visible match with a little around it, and how many there are. */
  async find(selector: string, margin: number): Promise<{ clip: Clip; matches: number } | null> {
    const { at } = await this.#get();
    const all = at.page.locator(selector);
    const matches = await all.count().catch((err: Error) => {
      throw new MockupsError(1, `"${selector}" isn't a valid selector`, [err.message.split("\n")[0]!]);
    });
    for (let i = 0; i < Math.min(matches, 50); i++) {
      if (!(await all.nth(i).isVisible())) continue;
      await all.nth(i).scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => undefined);
      const box = await all.nth(i).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, pw: document.documentElement.scrollWidth, ph: Math.max(document.documentElement.scrollHeight, innerHeight) };
      });
      if (box.width < 1 || box.height < 1) continue;
      const [x, y] = [Math.max(0, Math.floor(box.x - margin)), Math.max(0, Math.floor(box.y - margin))];
      return { matches, clip: { x, y, width: Math.min(box.pw, Math.ceil(box.x + box.width + margin)) - x, height: Math.min(box.ph, Math.ceil(box.y + box.height + margin)) - y } };
    }
    return null;
  }

  /** Where everything that matches these selectors is. */
  async boxes(selectors: string[]): Promise<{ x: number; y: number; w: number; h: number }[]> {
    const { at } = await this.#get();
    return at.page.evaluate((list) => list.flatMap((s) => [...document.querySelectorAll(s)].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height };
    })), selectors);
  }

  /**
   * Draws part of the page at any scale (1 is one image px per CSS px). The browser draws text and lines again at that
   * size, so they stay sharp, and the layout is still the one of the device. `small` takes longer to make a smaller file.
   */
  capture(clip: Clip, scale: number, small = false): Promise<Buffer> {
    // One at a time: two captures of the same page would both get the area of the last one.
    const next = this.#last.then(async () => {
      const { cdp } = await this.#get();
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: !small, captureBeyondViewport: true, clip: { ...clip, scale } });
      return Buffer.from(data, "base64");
    });
    this.#last = next.catch(() => undefined);
    return next;
  }

  /**
   * What the screen of a mobile browser shows, and how many of its px a CSS px has: a page wider than the screen is
   * zoomed out. Any capture of a part would end the browser's text size.
   */
  screen(): Promise<{ image: Buffer; scale: number }> {
    const next = this.#last.then(async () => {
      const { at, cdp } = await this.#get();
      const shown = await at.page.evaluate(() => visualViewport?.width ?? innerWidth);
      const image = Buffer.from((await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true })).data, "base64");
      // The width is at a fixed place in a PNG. It isn't the device's own density.
      return { image, scale: image.readUInt32BE(16) / shown };
    });
    this.#last = next.catch(() => undefined);
    return next;
  }

  async close(): Promise<void> {
    const open = this.#open;
    this.#open = null;
    await open?.at.context.close();
  }
}

export const notOnPage = (selector: string) => notFoundError(`Nothing visible matches ${selector}`, ["Check the selector, and the state it is in (--state)."]);
