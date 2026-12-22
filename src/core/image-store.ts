/**
 * The image files of a set (CONTRACT.md §7). An upload waits in `.mockups/uploads/` and moves to `.mockups/images/`
 * when feedback that uses it is sent. Only uploads are ever cleaned up, so a sent image can't be lost.
 */
import { lstat, mkdir, readdir, readFile, rm, utimes } from "node:fs/promises";
import { join } from "node:path";
import { notFoundError, validationError } from "./errors.ts";
import { move, sha256, writeAtomic } from "./fsutil.ts";
import { IMAGE_KINDS, IMAGE_LIMITS, IMAGE_NAME, imagesOf, megabytes, sniffImage } from "./image.ts";
import type { FeedbackSubmission, Presentation } from "./schema.ts";
import { safeRealpath, withSetLock, type MockupSet } from "./set.ts";

/** Unsent images are kept this long after a draft last showed them. */
export const UPLOAD_DAYS = 30;

const isFile = (path: string) => lstat(path).then((s) => s.isFile(), () => false);

export async function addImage(set: MockupSet, bytes: Uint8Array): Promise<{ name: string }> {
  if (bytes.length > IMAGE_LIMITS.bytes) throw validationError(`The image has ${megabytes(bytes.length)}; the limit is ${megabytes(IMAGE_LIMITS.bytes)}`);
  const type = sniffImage(bytes);
  if (!type) throw validationError(`This file isn't a ${IMAGE_KINDS} image`);
  const name = `${sha256(bytes)}.${type}`;
  return withSetLock(set, async () => {
    await removeExpired(set);
    if (await isFile(join(set.imagesDir, name))) return { name };
    const path = join(set.uploadsDir, name);
    if (await isFile(path)) await touch(path);
    else await writeAtomic(path, bytes);
    return { name };
  });
}

/** An image to show. Showing an unsent one keeps it for longer. */
export async function readImage(set: MockupSet, name: string): Promise<Buffer> {
  if (IMAGE_NAME.test(name)) {
    // In this order, because sending moves a file from the first to the second.
    for (const dir of [set.uploadsDir, set.imagesDir]) {
      const path = await safeRealpath(dir, join(dir, name));
      const bytes = path && (await readFile(path).catch(() => null));
      // An imported set can hold anything under an image's name.
      if (!bytes || !name.endsWith(`.${sniffImage(bytes)}`)) continue;
      if (dir === set.uploadsDir) await touch(path).catch(() => {});
      return bytes;
    }
  }
  throw notFoundError("This image doesn't exist");
}

/** Makes the images of a submission permanent. Runs under the set's write lock, before the feedback is written. */
export async function keepImages(set: MockupSet, submission: FeedbackSubmission): Promise<void> {
  const names = new Set(imagesOf(submission));
  if (names.size > IMAGE_LIMITS.count) throw validationError(`Feedback can have at most ${IMAGE_LIMITS.count} images, and this has ${names.size}`);
  let total = 0;
  const uploads: string[] = [];
  for (const name of names) {
    const kept = await lstat(join(set.imagesDir, name)).catch(() => null);
    const info = kept?.isFile() ? kept : await lstat(join(set.uploadsDir, name)).catch(() => null);
    if (!info?.isFile()) throw validationError("One of the images is no longer stored. Remove it and add it again.", [name]);
    if (info !== kept) uploads.push(name);
    total += info.size;
  }
  if (total > IMAGE_LIMITS.total) throw validationError(`The images have ${megabytes(total)} together; the limit is ${megabytes(IMAGE_LIMITS.total)}. Remove some of them.`);
  if (uploads.length) await mkdir(set.imagesDir, { recursive: true });
  for (const name of uploads) await move(join(set.uploadsDir, name), join(set.imagesDir, name));
}

/** Deletes uploads nobody sent or looked at for a long time. */
export async function cleanUploads(set: MockupSet): Promise<void> {
  if ((await expired(set)).length) await withSetLock(set, () => removeExpired(set));
}
async function removeExpired(set: MockupSet) {
  for (const path of await expired(set)) await rm(path, { force: true });
}
async function expired(set: MockupSet): Promise<string[]> {
  const before = Date.now() - UPLOAD_DAYS * 86_400_000;
  const paths = (await readdir(set.uploadsDir).catch(() => [])).map((name) => join(set.uploadsDir, name));
  const old = await Promise.all(paths.map((path) => lstat(path).then((s) => s.isFile() && s.mtimeMs < before, () => false)));
  return paths.filter((_, i) => old[i]);
}
const touch = (path: string) => utimes(path, new Date(), new Date());

/** The same feedback with absolute paths instead of names, for agents to open. */
export function withImagePaths(set: MockupSet, p: Presentation): Presentation {
  const paths = (names: string[]) => names.map((name) => join(set.imagesDir, name));
  const each = <T extends object>(entries: Record<string, T>) =>
    Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, Object.fromEntries(Object.entries(entry).map(([k, v]) => [k, /images$/i.test(k) ? paths(v as string[]) : v])) as T]));
  const comments = p.comments?.map((c) => (c.images ? { ...c, images: paths(c.images) } : c));
  return { ...p, verdicts: each(p.verdicts), answers: each(p.answers), ...(p.notesImages ? { notesImages: paths(p.notesImages) } : {}), ...(comments ? { comments } : {}) };
}
