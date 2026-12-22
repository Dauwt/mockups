/**
 * Images in feedback (CONTRACT.md §7): names, limits and what counts as one. The browser uses this file too, so it
 * has no Node imports; image-store.ts keeps the files.
 */
import type { FeedbackSubmission } from "./schema.ts";

const MB = 1024 * 1024;
export const IMAGE_LIMITS = {
  /** Bytes of one image. */
  bytes: 15 * MB,
  /** Images and bytes in one submission. */
  count: 20,
  total: 60 * MB,
} as const;
export const megabytes = (bytes: number) => `${Math.round((bytes / MB) * 10) / 10} MB`;

const TYPES = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" } as const;
export type ImageType = keyof typeof TYPES;
export const IMAGE_KINDS = "PNG, JPEG, WebP or GIF";
export const IMAGE_ACCEPT = Object.values(TYPES).join(",");

/** A file is named after its content, so a name can't point anywhere else. */
export const IMAGE_NAME = /^[0-9a-f]{64}\.(?:png|jpg|webp|gif)$/;
export const imageMime = (name: string): string => TYPES[name.slice(name.lastIndexOf(".") + 1) as ImageType];

/** The type by the file's first bytes. What the file is called or claims to be doesn't count. */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (text(0, 3) === "\xff\xd8\xff") return "jpg";
  if (text(0, 6) === "GIF87a" || text(0, 6) === "GIF89a") return "gif";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "webp";
  return null;
}

/** Every image feedback refers to, as often as it does. */
export function imagesOf(f: Pick<FeedbackSubmission, "verdicts" | "answers" | "notesImages" | "comments">): string[] {
  return [
    ...Object.values(f.verdicts).flatMap((v) => [...(v.keepImages ?? []), ...(v.noteImages ?? [])]),
    ...Object.values(f.answers).flatMap((a) => a.images ?? []),
    ...(f.notesImages ?? []),
    ...(f.comments ?? []).flatMap((c) => c.images ?? []),
  ];
}
export const imageCount = (n: number) => `${n} image${n === 1 ? "" : "s"}`;
