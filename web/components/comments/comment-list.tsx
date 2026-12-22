"use client";
/** Every comment of the version, in the review sheet. Pointing at one lights its pin up; a click goes to it. */
import { commentName, isEmpty } from "@core/comment.ts";
import type { Comment, ResolvedRound } from "@core/schema.ts";
import { Button, IconButton } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { Kbd } from "../ui/kbd.tsx";
import { splitLabel } from "../viewer/labels.ts";
import { fieldOf, type Comments } from "./comments.tsx";
import styles from "./comment-list.module.css";
import { NumberMark } from "./pin.tsx";

export function CommentList({ comments, round }: { comments: Comments; round: ResolvedRound }) {
  const { list, open, goTo, remove, light, marking, setMarking, uploads } = comments;
  const where = (c: Comment) => {
    const variation = round.variations.find((v) => v.id === c.variation);
    const state = variation?.states.find((s) => s.id === c.state);
    return [round.variations.length > 1 && variation && splitLabel(variation)[0], (variation?.states.length ?? 0) > 1 && state?.label, round.deviceDefinitions[c.device]?.name ?? c.device].filter(Boolean).join(" · ");
  };
  return (
    <div className={styles.comments}>
      {list.length > 0 && (
        <ul>
          {list.map((c) => {
            const failed = uploads.list.some((u) => u.field === fieldOf(c) && u.error);
            return (
              <li key={c.id} data-open={c.number === open || undefined} onPointerEnter={() => light(c.number)} onPointerLeave={() => light(null)}>
                <button type="button" className={styles.row} aria-current={c.number === open || undefined} onFocus={() => light(c.number)} onBlur={() => light(null)} onClick={() => goTo(c)}>
                  <NumberMark number={c.number} on={c.number === open} />
                  <span className={styles.about}>
                    <span className={styles.text}>{c.text?.trim() || (isEmpty(c) ? "Writing…" : "Only images")}</span>
                    <span className={styles.where}>
                      {commentName(c)}
                      <br />
                      {where(c)}
                      {c.images?.length ? (
                        <span className={styles.images}>
                          <Icon name="image" size={12} /> {c.images.length}
                        </span>
                      ) : null}
                    </span>
                    {failed && (
                      <span className={styles.failed}>
                        <Icon name="warning" size={12} /> An image wasn&apos;t added
                      </span>
                    )}
                  </span>
                </button>
                <IconButton icon="trash" label={`Delete comment ${c.number}`} side="left" className={styles.remove} onClick={() => remove(c)} />
              </li>
            );
          })}
        </ul>
      )}
      <Button wide icon="comment" aria-pressed={marking} onClick={() => setMarking(!marking)}>
        {marking ? "Stop commenting" : "Point at something"} <Kbd>C</Kbd>
      </Button>
    </div>
  );
}
