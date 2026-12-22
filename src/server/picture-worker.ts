/**
 * Makes the pictures `pictures.ts` asks for. A process of its own, with the lowest priority, so that the app keeps
 * answering at once. It never installs a browser, and leaves a while after its last picture.
 */
import { constants, setPriority } from "node:os";
import { writeAtomic } from "../core/fsutil.ts";
import { launchBrowser, Render } from "../cli/render.ts";
import type { PictureAnswer, PictureJob } from "./pictures.ts";

const SIDE_BY_SIDE = 2;
const IDLE_MS = 8000;

// Before the browser starts, which inherits it.
try {
  setPriority(constants.priority.PRIORITY_LOW);
} catch {
  // Not allowed here; it is only a courtesy.
}

const say = (answer: PictureAnswer) => new Promise((resolve) => process.send?.(answer, resolve));
const queue: PictureJob[] = [];
let running = 0;
let idle: NodeJS.Timeout | undefined;
const browser = launchBrowser({ install: false });
browser.catch(async () => {
  await say({ missing: true });
  process.exit(0);
});
const leave = async () => {
  await (await browser).close();
  process.exit(0);
};
process.on("disconnect", leave);

async function make({ id, url, path, width, height, scale }: PictureJob) {
  const page = new Render(await browser, { url, width, height, dpr: 1 });
  try {
    const image = await page.capture({ x: 0, y: 0, width, height }, scale, true);
    // Something that couldn't be reached now, such as a font, would be missing for good.
    const whole = !page.errors.some((e) => /^request: .*\(net::/.test(e));
    if (whole) await writeAtomic(path, image);
    await say({ id, ok: whole });
  } catch {
    await say({ id, ok: false });
  } finally {
    await page.close().catch(() => undefined);
  }
}

async function next() {
  clearTimeout(idle);
  if (running >= SIDE_BY_SIDE) return;
  const job = queue.shift();
  if (!job) {
    if (!running) idle = setTimeout(leave, IDLE_MS);
    return;
  }
  running++;
  void next();
  await make(job);
  running--;
  void next();
}
process.on("message", (job: PictureJob) => {
  queue.push(job);
  void next();
});
