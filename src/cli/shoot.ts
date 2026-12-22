/**
 * `mockups shoot` and `validate --browser` (CONTRACT.md §9): render mockups in
 * Chromium at exact viewports with Playwright.
 */
import { printable } from "../core/comment.ts";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { displayOf, pageArea } from "../core/display.ts";
import { MockupsError } from "../core/errors.ts";
import type { SetRef } from "../core/library.ts";
import type { Display, ResolvedRound, Theme } from "../core/schema.ts";
import { mockupUrl } from "../core/urls.ts";
import { launchBrowser, openPage, pooled } from "./render.ts";

export interface FrameJob {
  variation: string;
  state: string;
  device: string;
  orientation: "portrait" | "landscape";
  theme: Theme;
  /** The mode that applied: `app` for a device without a browser. */
  display: Display;
  url: string;
  width: number;
  height: number;
  dpr: number;
}

/** Expands a resolved round into one job per state × device × theme. */
export function jobsFor(
  origin: string,
  ref: SetRef,
  round: ResolvedRound,
  version: number | null,
  filter: { variation?: string; states?: string[]; devices?: { device: string; orientation: string }[]; themes?: Theme[]; display?: Display },
): FrameJob[] {
  const display = displayOf(round, filter.display);
  const jobs: FrameJob[] = [];
  for (const v of round.variations) {
    if (filter.variation && v.id !== filter.variation) continue;
    for (const s of v.states) {
      if (filter.states?.length && !filter.states.includes(s.id)) continue;
      const slots = filter.devices?.length ? filter.devices : s.devices;
      const themes = filter.themes?.length ? s.themes.filter((t) => filter.themes!.includes(t)) : s.themes;
      for (const slot of slots) {
        const d = round.deviceDefinitions[slot.device];
        const area = d && pageArea(d, slot.orientation as "portrait" | "landscape", display);
        if (!d || !area) throw new MockupsError(4, `Device ${slot.device}:${slot.orientation} is not available for this round`);
        for (const theme of themes) {
          const orientation = slot.orientation as "portrait" | "landscape";
          const url = mockupUrl({ origin, ref, round, version, file: v.file, query: s.query, device: d, orientation, theme, display });
          jobs.push({
            variation: v.id,
            state: s.id,
            device: d.id,
            orientation,
            theme,
            display: area.display,
            url,
            width: area.page.width,
            height: area.page.height,
            dpr: d.dpr,
          });
        }
      }
    }
  }
  return jobs;
}

export interface ShotResult extends FrameJob {
  path: string;
}

/** One file per render, at the device's own pixel density. */
export async function shoot(jobs: FrameJob[], outDir: string, label: string, opts: { fullPage: boolean; chromeUrl?: (job: FrameJob) => string }): Promise<ShotResult[]> {
  const browser = await launchBrowser();
  try {
    return await pooled(jobs, async (job) => {
      const dir = join(outDir, job.variation, label);
      await mkdir(dir, { recursive: true });
      const path = join(dir, `${job.state}.${job.device}-${job.orientation}.${job.theme}${job.display === "app" ? ".app" : ""}${opts.chromeUrl ? ".chrome" : ""}.png`);
      if (opts.chromeUrl) {
        const context = await browser.newContext({ viewport: { width: job.width + 400, height: job.height + 600 }, deviceScaleFactor: job.dpr });
        const page = await context.newPage();
        await page.goto(opts.chromeUrl(job), { waitUntil: "load" });
        const frame = page.locator("[data-frame-root]");
        await frame.waitFor({ timeout: 15_000 });
        await page.waitForTimeout(500);
        await frame.screenshot({ path, omitBackground: true });
        await context.close();
      } else {
        const { page, context, size } = await openPage(browser, job);
        if (size.w !== job.width || size.h !== job.height) {
          throw new MockupsError(1, `Rendered viewport ${size.w}×${size.h} doesn't match ${job.device} ${job.width}×${job.height}`);
        }
        await page.screenshot({ path, fullPage: opts.fullPage });
        await context.close();
      }
      return { ...job, path };
    });
  } finally {
    await browser.close();
  }
}

export interface BrowserProblem {
  job: FrameJob;
  message: string;
}

/** `validate --browser`: load every state and report errors, failed requests and overflow. */
export async function browserCheck(jobs: FrameJob[]): Promise<BrowserProblem[]> {
  const browser = await launchBrowser();
  try {
    const found = await pooled(jobs, async (job) => {
      const out: BrowserProblem[] = [];
      try {
        const { errors, failed, size, context } = await openPage(browser, job, false);
        for (const e of errors) out.push({ job, message: `console error: ${printable(e)}` });
        for (const f of failed) out.push({ job, message: `failed request: ${printable(f)}` });
        if (size.sw > size.w + 1) out.push({ job, message: `horizontal overflow: content is ${size.sw}px wide in a ${size.w}px viewport` });
        await context.close();
      } catch (err) {
        out.push({ job, message: `failed to load: ${printable((err as Error).message)}` });
      }
      return out;
    });
    return found.flat();
  } finally {
    await browser.close();
  }
}
