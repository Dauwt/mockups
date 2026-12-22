"use client";
/** Small pictures of the images in feedback. A click shows one large. */
import { useRef, useState } from "react";
import type { SetRef } from "@core/library.ts";
import { paths } from "@core/urls.ts";
import { IconButton } from "./button.tsx";
import { cx } from "./cx.ts";
import { Icon } from "./icon.tsx";
import styles from "./image-strip.module.css";

export function ImageStrip({ refs, images, onRemove, className }: { refs: SetRef; images: readonly string[]; onRemove?: (name: string) => void; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  if (!images.length) return null;
  const at = shown === null ? null : Math.min(shown, images.length - 1);
  const title = (i: number) => (images.length > 1 ? `Image ${i + 1} of ${images.length}` : "Image");
  const step = (by: number) => setShown((i) => ((i ?? 0) + by + images.length) % images.length);
  return (
    <>
      <ul className={cx(styles.strip, className)}>
        {images.map((name, i) => (
          <li key={name} className={styles.item}>
            {missing.has(name) ? (
              <span className={styles.missing} role="img" aria-label={`${title(i)} is no longer stored`} title="This image is no longer stored. Remove it and add it again.">
                <Icon name="warning" />
              </span>
            ) : (
              <button
                type="button"
                className={styles.thumb}
                aria-label={`Show ${title(i).toLowerCase()} large`}
                onClick={() => {
                  setShown(i);
                  dialog.current?.showModal();
                }}
              >
                <img src={paths.image(refs, name)} alt="" decoding="async" onError={() => setMissing((m) => new Set(m).add(name))} />
              </button>
            )}
            {onRemove && (
              <button type="button" className={styles.remove} aria-label={`Remove ${title(i).toLowerCase()}`} onClick={() => onRemove(name)}>
                <Icon name="close" size={11} strokeWidth={2.4} />
              </button>
            )}
          </li>
        ))}
      </ul>
      <dialog
        ref={dialog}
        className={styles.viewer}
        aria-label={at === null ? undefined : title(at)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (images.length > 1 && (e.key === "ArrowRight" || e.key === "ArrowLeft")) step(e.key === "ArrowRight" ? 1 : -1);
        }}
        onClick={(e) => (e.target as Element).closest("button") || dialog.current?.close()}
      >
        {at !== null && (
          <>
            <img src={paths.image(refs, images[at]!)} alt={title(at)} />
            <div className={styles.bar}>
              {images.length > 1 && (
                <>
                  <IconButton icon="chevronLeft" label="Previous image" side="top" onClick={() => step(-1)} />
                  <span>
                    {at + 1} / {images.length}
                  </span>
                  <IconButton icon="chevronRight" label="Next image" side="top" onClick={() => step(1)} />
                </>
              )}
              <IconButton icon="close" label="Close" side="top" onClick={() => dialog.current?.close()} />
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
