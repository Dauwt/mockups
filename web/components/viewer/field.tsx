"use client";
/** A text field that grows with what is written and takes images: pasted, dropped or chosen. */
import { useEffect, useId, useRef, useState } from "react";
import { IMAGE_ACCEPT, IMAGE_KINDS, IMAGE_LIMITS, megabytes } from "@core/image.ts";
import type { SetRef } from "@core/library.ts";
import { pastedFiles, type Upload, type Uploads } from "@/lib/use-uploads.ts";
import { useMentions } from "../comments/mentions.tsx";
import { Button, IconButton } from "../ui/button.tsx";
import { ImageStrip } from "../ui/image-strip.tsx";
import styles from "./field.module.css";

interface Props {
  /** Tells the fields of the sheet apart. */
  id: string;
  refs: SetRef;
  label: string;
  value: string;
  images: readonly string[] | undefined;
  uploads: Uploads;
  rows?: number;
  /** Not on touch screens, where it would open the keyboard. */
  autoFocus?: boolean;
  /** The comment this field belongs to, by number. */
  self?: number;
  onChange: (value: string) => void;
  /** Called when an upload is done, maybe much later, so it gets the images of that moment. */
  onImages: (change: (images: string[]) => string[]) => void;
}

const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");

export function Field({ id, refs, label, value, images = [], uploads, rows = 2, autoFocus = false, self, onChange, onImages }: Props) {
  const text = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const errors = useId();
  const mentions = useMentions({ field: text, onChange, self });
  useEffect(() => {
    const el = text.current;
    if (!autoFocus || !el || matchMedia("(pointer: coarse)").matches) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);
  const mine = uploads.list.filter((u) => u.field === id);
  const failed = mine.filter((u) => u.error);
  const add = (files: File[]) => uploads.add(id, files, (name) => onImages((all) => (all.includes(name) ? all : [...all, name])));
  return (
    <div>
      <div
        className={styles.field}
        data-over={over || undefined}
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
          setOver(true);
        }}
        onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget as Node | null) || setOver(false)}
        onDrop={(e) => {
          setOver(false);
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          add([...e.dataTransfer.files]);
        }}
      >
        <textarea
          ref={text}
          rows={rows}
          aria-label={label}
          aria-describedby={failed.length ? errors : undefined}
          placeholder={label}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            mentions.read();
          }}
          {...mentions.props}
          onPaste={(e) => {
            const files = pastedFiles(e.clipboardData);
            if (!files) return;
            e.preventDefault();
            add(files);
          }}
        />
        {mentions.list}
        <div className={styles.add}>
          <IconButton icon="image" label={`Add images, or paste or drop them here. ${IMAGE_KINDS}, up to ${megabytes(IMAGE_LIMITS.bytes)} each.`} side="left" onClick={() => picker.current?.click()} />
        </div>
        <input
          ref={picker}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = ""; // The same file can be chosen again.
          }}
        />
        {(images.length > 0 || mine.length > failed.length) && (
          <div className={styles.images}>
            <ImageStrip
              refs={refs}
              images={images}
              onRemove={(name) => {
                onImages((all) => all.filter((x) => x !== name));
                text.current?.focus();
              }}
            />
            {mine.map((u) => !u.error && <Progress key={u.id} upload={u} />)}
          </div>
        )}
      </div>
      <div id={errors} role="alert">
        {failed.map((u) => (
          <p key={u.id} className={styles.error}>
            <span>
              {u.file.name || "The image"} wasn&apos;t added. {u.error}
            </span>
            {u.retry && (
              <Button variant="ghost" onClick={() => uploads.again(u.id)}>
                Try again
              </Button>
            )}
            <IconButton icon="close" label="Dismiss" side="left" onClick={() => uploads.dismiss(u.id)} />
          </p>
        ))}
      </div>
    </div>
  );
}

const Progress = ({ upload }: { upload: Upload }) => (
  <div className={styles.progress} role="progressbar" aria-label={`Adding ${upload.file.name || "an image"}`} aria-valuenow={Math.round(upload.progress * 100)}>
    <i style={{ transform: `scaleX(${upload.progress})` }} />
  </div>
);
