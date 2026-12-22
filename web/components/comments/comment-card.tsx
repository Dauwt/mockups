"use client";
/** Where a comment is written, beside its pin. What is written is kept at once; closing only closes. */
import type { Spot } from "@core/comment.ts";
import { commentName, isEmpty } from "@core/comment.ts";
import type { Comment } from "@core/schema.ts";
import { CanvasCard } from "../canvas/canvas.tsx";
import { Button, IconButton } from "../ui/button.tsx";
import { Field } from "../viewer/field.tsx";
import styles from "./comment-card.module.css";
import { fieldOf, type Comments } from "./comments.tsx";
import { NumberMark } from "./pin.tsx";

export function CommentCard({ comment: c, spot, comments, anchor }: { comment: Comment; spot: Spot; comments: Comments; anchor: () => Element | null }) {
  const { refs, uploads, change, close, remove } = comments;
  const name = commentName(c, 60);
  return (
    <CanvasCard anchor={anchor} className={styles.card!} aria-label={`Comment ${c.number}`}>
      <div
        onKeyDown={(e) => {
          if (e.defaultPrevented) return;
          if (e.key !== "Escape" && !(e.key === "Enter" && (e.ctrlKey || e.metaKey))) return;
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
      >
        <header className={styles.header}>
          <NumberMark number={c.number} on />
          <span title={name}>{name}</span>
          {!isEmpty(c) && <IconButton icon="trash" label="Delete" side="top" onClick={() => remove(c)} />}
          <IconButton icon="close" label="Close" shortcut="Esc" side="top" onClick={close} />
        </header>
        {(spot.lost || spot.away) && <p className={styles.where}>{spot.away ? "Scrolled out of view." : "Not on screen now. It may be in a menu or dialog that is closed."}</p>}
        <Field
          id={fieldOf(c)}
          refs={refs}
          uploads={uploads}
          rows={2}
          autoFocus
          self={c.number}
          label="What about this?"
          value={c.text ?? ""}
          images={c.images}
          onChange={(text) => change(c.id, () => ({ text }))}
          onImages={(fn) => change(c.id, (now) => ({ images: fn(now.images ?? []) }))}
        />
        <footer className={styles.footer}>
          <span>Sent with your review</span>
          <Button onClick={close}>{isEmpty(c) ? "Cancel" : "Done"}</Button>
        </footer>
      </div>
    </CanvasCard>
  );
}
