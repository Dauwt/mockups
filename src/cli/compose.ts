/** Puts renders together in one image, and compares pixels, inside the Chromium that made them (CONTRACT.md §9). */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { Browser, Page } from "playwright-core";
import type { Rect } from "../core/compare.ts";
import { LINE, MARGIN, TITLE_LINE, type Sheet } from "../core/sheet.ts";

const require = createRequire(import.meta.url);

/** An outline on the sheet, in its px. */
export interface Mark {
  rect: Rect;
  /** Edges it has to stay in: the render it belongs to. */
  within: Rect;
  number?: number;
  /** For what is only on this side. */
  dashed?: boolean;
  /** A point the number belongs to, instead of the outline's corner. */
  at?: { x: number; y: number };
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The interface's own font, so captions have the same width on every computer. */
let font: Promise<string> | undefined;
const inter = () =>
  (font ??= readFile(require.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")).then(
    (file) => `@font-face{font-family:Sheet;font-weight:100 900;src:url(data:font/woff2;base64,${file.toString("base64")}) format("woff2")}`,
    () => "",
  ));

function marksHtml(marks: Mark[]): string {
  const badges: Rect[] = [];
  return marks
    .map(({ rect, within, number, dashed, at }) => {
      const x = Math.max(within.x, rect.x - 3);
      const y = Math.max(within.y, rect.y - 3);
      const w = Math.min(within.x + within.w, rect.x + rect.w + 3) - x;
      const h = Math.min(within.y + within.h, rect.y + rect.h + 3) - y;
      if (w <= 0 || h <= 0) return "";
      let badge = "";
      if (number !== undefined) {
        // On the corner, outside when there is room, and never on top of another number.
        const size = { w: String(number).length * 8 + 9, h: 17 };
        const spots = (at ? [{ x: at.x + 8, y: at.y - 9 }, { x: at.x - size.w - 8, y: at.y - 9 }, { x: at.x - size.w / 2, y: at.y - 26 }, { x: at.x - size.w / 2, y: at.y + 9 }] : [
          { x: x - size.w, y: y - 1 }, { x, y: y - size.h }, { x: x + w - size.w, y: y - size.h }, { x: x + w, y: y - 1 }, { x, y: y + h }, { x: x + w - size.w, y: y + h }, { x, y }, { x: x + size.w + 2, y }, { x: x + (size.w + 2) * 2, y },
        ]).filter((s) => s.x >= within.x && s.y >= within.y && s.x + size.w <= within.x + within.w && s.y + size.h <= within.y + within.h);
        const free = spots.find((s) => badges.every((b) => s.x >= b.x + b.w || s.x + size.w <= b.x || s.y >= b.y + b.h || s.y + size.h <= b.y)) ?? spots[0] ?? { x, y };
        badges.push({ ...free, ...size });
        badge = `<b class="n" style="left:${free.x}px;top:${free.y}px;width:${size.w}px">${number}</b>${at ? `<u class="p" style="left:${at.x - 6}px;top:${at.y - 6}px"></u>` : ""}`;
      }
      return `<i class="m${dashed ? " d" : ""}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"></i>${badge}`;
    })
    .join("");
}

export async function drawSheet(browser: Browser, sheet: Sheet, images: Buffer[], marks: Mark[] = []): Promise<Buffer> {
  const context = await browser.newContext({ viewport: { width: sheet.width, height: sheet.height }, deviceScaleFactor: 1, javaScriptEnabled: true });
  try {
    const page = await context.newPage();
    const title = sheet.title.map((line, i) => `<p class="t" style="top:${MARGIN - 2 + i * TITLE_LINE}px">${escape(line)}</p>`).join("");
    const renders = sheet.placements
      .map((p, i) => {
        const caption = p.caption.map((c, n) => `<p class="${c.strong ? "s" : "c"}" style="left:${p.x}px;top:${p.y - 3 - (p.caption.length - n) * LINE}px">${escape(c.text)}</p>`).join("");
        return `${caption}<img style="left:${p.x}px;top:${p.y}px;width:${p.width}px;height:${p.height}px" src="data:image/png;base64,${images[i]!.toString("base64")}">`;
      })
      .join("");
    await page.setContent(
      `<!doctype html><meta charset="utf-8"><style>${await inter()}
*{margin:0;box-sizing:border-box}body{background:#d9dade;color:#16171a;font:500 13px/${LINE}px Sheet,sans-serif}
body>*{position:absolute;white-space:nowrap}.t{left:${MARGIN}px;font-size:15px;line-height:${TITLE_LINE}px;font-weight:650}.s{font-weight:650}.c{color:#3c3f46}
img{outline:1px solid #8b8f98}
.m{border:2px solid #d6006c;border-radius:3px;outline:1px solid #fff}.m.d{border-style:dashed}
.p{z-index:1;width:12px;height:12px;border-radius:50%;background:#d6006c;border:2px solid #fff;box-shadow:0 0 0 1px #d6006c}
.n{z-index:1;height:17px;background:#d6006c;color:#fff;font:700 12px/17px Sheet,sans-serif;text-align:center;border-radius:3px;box-shadow:0 0 0 1px #fff}</style>${title}${renders}${marksHtml(marks)}`,
      { waitUntil: "load" },
    );
    await page.evaluate(() => Promise.all([document.fonts.load("500 13px Sheet"), ...[...document.images].map((i) => i.decode())]).then(() => undefined));
    return await page.screenshot({ clip: { x: 0, y: 0, width: sheet.width, height: sheet.height } });
  } finally {
    await context.close();
  }
}

export interface PixelDiff {
  same: boolean;
  /** Areas that look different, in CSS px, largest first. */
  areas: Rect[];
  sizes: { a: { w: number; h: number }; b: { w: number; h: number } };
}

/** Compares images without any library: a canvas decodes them. */
export class PixelTools {
  /** Each context has a process of its own, so several images are read at once. */
  readonly #pages: Page[];
  #turn = 0;
  private constructor(pages: Page[]) {
    this.#pages = pages;
  }
  static async open(browser: Browser): Promise<PixelTools> {
    return new PixelTools(await Promise.all([1, 2, 3].map(async () => (await browser.newContext()).newPage())));
  }
  get #page(): Page {
    return this.#pages[this.#turn++ % this.#pages.length]!;
  }

  /**
   * `block` is the side of the squares compared, and `threshold` how much their mean colour must differ (0–255).
   * `width` scales both to that many px first, for a screenshot with another density.
   */
  diff(a: Buffer, b: Buffer, o: { block: number; threshold: number; width?: number }): Promise<PixelDiff> {
    if (a.equals(b)) return Promise.resolve({ same: true, areas: [], sizes: { a: { w: 0, h: 0 }, b: { w: 0, h: 0 } } });
    return this.#page.evaluate(
      async ({ a, b, block, threshold, width }) => {
        const read = async (data: string) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
          const w = width ?? bitmap.width;
          const h = Math.round((bitmap.height * w) / bitmap.width);
          const canvas = new OffscreenCanvas(w, h);
          const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(bitmap, 0, 0, w, h);
          return { w, h, natural: { w: bitmap.width, h: bitmap.height }, px: ctx.getImageData(0, 0, w, h).data };
        };
        const [p, q] = await Promise.all([read(a), read(b)]);
        // What only one of them is long enough to have is told by its elements.
        const [w, h] = [Math.min(p.w, q.w), Math.min(p.h, q.h)];
        const [cols, rows] = [Math.ceil(w / block), Math.ceil(h / block)];
        const hot = new Uint8Array(cols * rows);
        let any = false;
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            const sum = [0, 0, 0];
            let count = 0;
            let worst = 0;
            for (let y = row * block; y < Math.min(h, (row + 1) * block); y++) {
              for (let x = col * block; x < Math.min(w, (col + 1) * block); x++) {
                count++;
                const [i, j] = [(y * p.w + x) * 4, (y * q.w + x) * 4];
                for (let c = 0; c < 3; c++) {
                  const d = p.px[i + c]! - q.px[j + c]!;
                  sum[c]! += d;
                  worst = Math.max(worst, Math.abs(d));
                }
              }
            }
            if (worst > 2) any = true;
            // Small blocks answer to one pixel; large ones to their mean, which forgives text half a pixel away.
            if ((block <= 8 ? worst / 2 : Math.max(...sum.map((s) => Math.abs(s) / count))) > threshold) hot[row * cols + col] = 1;
          }
        }
        const areas: { x: number; y: number; w: number; h: number }[] = [];
        for (let start = 0; start < hot.length; start++) {
          if (hot[start] !== 1) continue;
          let [x1, y1, x2, y2] = [cols, rows, 0, 0];
          const stack = [start];
          hot[start] = 2;
          while (stack.length) {
            const at = stack.pop()!;
            const [cx, cy] = [at % cols, Math.floor(at / cols)];
            [x1, y1, x2, y2] = [Math.min(x1, cx), Math.min(y1, cy), Math.max(x2, cx + 1), Math.max(y2, cy + 1)];
            for (let ny = Math.max(0, cy - 2); ny <= Math.min(rows - 1, cy + 2); ny++) {
              for (let nx = Math.max(0, cx - 2); nx <= Math.min(cols - 1, cx + 2); nx++) {
                if (hot[ny * cols + nx] === 1) {
                  hot[ny * cols + nx] = 2;
                  stack.push(ny * cols + nx);
                }
              }
            }
          }
          areas.push({ x: x1 * block, y: y1 * block, w: Math.min(w, x2 * block) - x1 * block, h: Math.min(h, y2 * block) - y1 * block });
        }
        return { same: !any && p.w === q.w && p.h === q.h, areas: areas.sort((m, n) => n.w * n.h - m.w * m.h), sizes: { a: p.natural, b: q.natural } };
      },
      { a: a.toString("base64"), b: b.toString("base64"), ...o },
    );
  }

  /**
   * Colours at a grid of points in each group of rectangles, read from images of the same size: for each group, what every
   * image has there and how many points had the same.
   */
  colours(images: Buffer[], groups: Rect[][]): Promise<{ at: number[][]; count: number }[][]> {
    return this.#page.evaluate(
      async ({ images, groups }) => {
        const read = async (data: string) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
          const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(bitmap, 0, 0);
          return { w: bitmap.width, h: bitmap.height, px: ctx.getImageData(0, 0, bitmap.width, bitmap.height).data };
        };
        const all = await Promise.all(images.map(read));
        return groups.map((rects) => {
          const found = new Map<string, { at: number[][]; count: number }>();
          for (const r of rects) {
            const [across, down] = [Math.min(24, Math.max(2, Math.round(r.w / 4))), Math.min(6, Math.max(2, Math.round(r.h / 4)))];
            for (let i = 0; i < across; i++) {
              for (let j = 0; j < down; j++) {
                const [x, y] = [Math.floor(r.x + ((i + 0.5) / across) * r.w), Math.floor(r.y + ((j + 0.5) / down) * r.h)];
                if (all.some((p) => x < 0 || y < 0 || x >= p.w || y >= p.h)) continue;
                const at = all.map((p) => [...p.px.subarray((y * p.w + x) * 4, (y * p.w + x) * 4 + 3)]);
                const key = at.join("|");
                const known = found.get(key);
                if (known) known.count++;
                else found.set(key, { at, count: 1 });
              }
            }
          }
          return [...found.values()];
        });
      },
      { images: images.map((i) => i.toString("base64")), groups },
    );
  }

  /** Scales an image to exactly this size. */
  async resize(image: Buffer, clip: Rect, width: number, height: number): Promise<Buffer> {
    const data = await this.#page.evaluate(
      async ({ image, clip, width, height }) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob());
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [width, height];
        const ctx = canvas.getContext("2d")!;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bitmap, clip.x, clip.y, clip.w, clip.h, 0, 0, width, height);
        return canvas.toDataURL("image/png").split(",")[1]!;
      },
      { image: image.toString("base64"), clip, width, height },
    );
    return Buffer.from(data, "base64");
  }
}
