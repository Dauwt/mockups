"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import { IMAGE_KINDS, IMAGE_LIMITS, megabytes, sniffImage } from "@core/image.ts";
import type { SetRef } from "@core/library.ts";
import { useImageUpload } from "./client.tsx";

/** An image on its way into a field, or one that didn't make it. */
export interface Upload {
  id: number;
  /** The field it was added to. */
  field: string;
  file: File;
  /** From 0 to 1. */
  progress: number;
  error?: string;
  /** Sending it again may work. */
  retry?: boolean;
}

export interface Uploads {
  list: Upload[];
  add: (field: string, files: File[], onDone: (name: string) => void) => void;
  again: (id: number) => void;
  dismiss: (id: number) => void;
}

/** Uploads of every field of the sheet, so one keeps going while another variation is on screen. */
export function useUploads(refs: SetRef, /** The version they are for. */ scope: string, /** Images already in the feedback. */ count: () => number): Uploads {
  const upload = useImageUpload(refs);
  const [all, setList] = useState<(Upload & { scope: string })[]>([]);
  const list = useMemo(() => all.filter((u) => u.scope === scope), [all, scope]);
  const next = useRef(0);
  /** One after the other, so images keep the order they were added in. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  const running = useRef(new Map<number, () => void>());
  const patch = useCallback((id: number, change: Partial<Upload>) => setList((l) => l.map((u) => (u.id === id ? { ...u, ...change } : u))), []);
  const dismiss = useCallback((id: number) => {
    running.current.delete(id);
    setList((l) => l.filter((u) => u.id !== id));
  }, []);

  const start = async (id: number, file: File, onDone: (name: string) => void) => {
    const again = () => void start(id, file, onDone);
    running.current.set(id, again);
    patch(id, { progress: 0, error: undefined, retry: false });
    try {
      const name = await upload(file, (progress) => patch(id, { progress }));
      if (!running.current.has(id)) return; // Dismissed meanwhile.
      onDone(name);
      dismiss(id);
    } catch (e) {
      patch(id, { error: (e as Error).message, retry: true });
    }
  };

  const add: Uploads["add"] = (field, files, onDone) => {
    let room = IMAGE_LIMITS.count - count() - list.filter((u) => !u.error).length;
    for (const file of files) {
      const id = next.current++;
      const show = (error?: string) => setList((l) => [...l, { id, scope, field, file, progress: 0, ...(error ? { error } : {}) }]);
      if (room-- <= 0) {
        show(`Feedback can have ${IMAGE_LIMITS.count} images.`);
        continue;
      }
      if (file.size > IMAGE_LIMITS.bytes) {
        show(`It has ${megabytes(file.size)}; the limit is ${megabytes(IMAGE_LIMITS.bytes)}.`);
        continue;
      }
      show();
      queue.current = queue.current
        .then(() => file.slice(0, 12).arrayBuffer())
        .then((head) => (sniffImage(new Uint8Array(head)) ? start(id, file, onDone) : patch(id, { error: `Only ${IMAGE_KINDS} images can be added.` })))
        .catch(() => patch(id, { error: "The file can't be read." }));
    }
  };
  return { list, add, again: (id) => running.current.get(id)?.(), dismiss };
}

/**
 * The images of a paste, or `null` to let the browser paste the text. Spreadsheets and documents put a picture of the
 * copied text beside it, and then the text is what was meant. A copied file or web image brings only its address.
 */
export function pastedFiles(data: DataTransfer): File[] | null {
  const files = [...data.files];
  if (!files.length) return null;
  const text = data.getData("text/plain").trim();
  const isAddress = text.split(/\r?\n/).every((line) => /^(?:https?|file|data|blob):\S*$|^(?:\/|[A-Za-z]:\\).+$/.test(line.trim()) || files.some((f) => f.name === line.trim()));
  return text && !isAddress ? null : files;
}
