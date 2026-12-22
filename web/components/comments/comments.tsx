"use client";
/** The comments of the version on screen, and what is happening with them. Everything on the review screen shares this. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { COMMENT_LIMITS, isEmpty, type Point } from "@core/comment.ts";
import type { SetRef } from "@core/library.ts";
import type { Comment, ResolvedRound, ResolvedState, ResolvedVariation } from "@core/schema.ts";
import { commentQuery, parseDevicesParam } from "@core/urls.ts";
import { highestNumber } from "@/lib/draft.ts";
import type { ChangeDraft, Draft } from "@/lib/use-draft.ts";
import type { useQuery } from "@/lib/use-query.ts";
import type { Uploads } from "@/lib/use-uploads.ts";
import { useToast } from "../toast.tsx";

export interface Comments {
  refs: SetRef;
  uploads: Uploads;
  /** The ones that say something, and the open one. By number. */
  list: Comment[];
  /** How many a variation has, or one of its states. */
  count: (variation: string, state?: string) => number;
  /** Clicks on mockups place comments. */
  marking: boolean;
  setMarking: (on: boolean) => void;
  hidden: boolean;
  setHidden: (hidden: boolean) => void;
  /** Number of the open one. */
  open: number | null;
  /** Opens one that is on screen, on the device where it was clicked. */
  show: (number: number, frame: string) => void;
  /** The device whose pin was clicked. */
  frame: string | null;
  /** Goes to where one was made and opens it. */
  goTo: (c: Comment) => void;
  /** The one to go to. A new object every time. */
  target: { number: number } | null;
  close: () => void;
  add: (c: Omit<Comment, "id" | "number">, frame: string) => void;
  change: (id: string, change: (c: Comment) => Partial<Comment>) => void;
  remove: (c: Comment) => void;
  /** Lit up because its row in the sheet is pointed at. */
  lit: number | null;
  light: (number: number | null) => void;
  /** How far a pin was dragged from its place, in the mockup's pixels. */
  aside: Readonly<Record<string, Point>>;
  moveAside: (id: string, by: Point) => void;
}

const Context = createContext<Comments | null>(null);
/** `null` for live files, which take no feedback. */
export const useComments = () => useContext(Context);
export const CommentsProvider = ({ value, children }: { value: Comments | null; children: ReactNode }) => <Context value={value}>{children}</Context>;

/** Not `randomUUID`: browsers don't have it on the local network. */
const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, "0")).join("");

interface Source {
  refs: SetRef;
  round: ResolvedRound;
  variation: ResolvedVariation;
  state: ResolvedState;
  draft: Draft;
  changeDraft: ChangeDraft;
  uploads: Uploads;
  query: ReturnType<typeof useQuery>;
  enabled: boolean;
}

export function useCommentsState({ refs, round, variation, state, draft, changeDraft, uploads, query: { query, set: setQuery }, enabled }: Source): Comments | null {
  const { toast } = useToast();
  const asked = Number(query.get("comment"));
  const all = draft.comments;
  const open = enabled && all?.some((c) => c.number === asked) ? asked : null;
  const [marking, setMarking] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [frame, setFrame] = useState<string | null>(null);
  const [target, setTarget] = useState<{ number: number } | null>(null);
  const [lit, light] = useState<number | null>(null);
  const [aside, setAside] = useState<Record<string, Point>>({});

  const list = useMemo(() => (all ?? []).filter((c) => !isEmpty(c) || c.number === open || uploads.list.some((u) => u.field === fieldOf(c))), [all, open, uploads.list]);
  const latest = useRef({ all, uploads, open });
  latest.current = { all, uploads, open };

  // A link to a comment goes there once, as soon as the draft is loaded.
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current || open === null) return;
    linked.current = true;
    if (!target) setTarget({ number: open });
  }, [open, target]);

  // One that was opened here and left without a word was never made, so its number is free again.
  const before = useRef<number | null>(null);
  useEffect(() => {
    const left = before.current;
    before.current = open;
    if (left === null || left === open) return;
    const c = latest.current.all?.find((x) => x.number === left);
    if (!c || !isEmpty(c) || latest.current.uploads.list.some((u) => u.field === fieldOf(c))) return;
    changeDraft((d) => ({ ...d, comments: (d.comments ?? []).filter((x) => x.id !== c.id || !isEmpty(x)) }));
  }, [open, changeDraft]);

  // It belongs to a state, so it closes when another one is shown.
  const shownIn = open === null ? null : all!.find((c) => c.number === open)!;
  const elsewhere = shownIn !== null && (shownIn.variation !== variation.id || shownIn.state !== state.id || query.get("view") === "all");
  useEffect(() => {
    if (elsewhere) setQuery({ comment: null });
  }, [elsewhere, setQuery]);

  const show = useCallback(
    (number: number, on: string) => {
      linked.current = true;
      setFrame(on);
      setQuery({ comment: String(number) });
    },
    [setQuery],
  );
  const close = useCallback(() => setQuery({ comment: null }), [setQuery]);
  const goTo = useCallback(
    (c: Comment) => {
      linked.current = true;
      setFrame(null);
      setHidden(false);
      setQuery(commentQuery(c, round, parseDevicesParam(query.get("devices"))));
      setTarget({ number: c.number });
    },
    [round, query, setQuery],
  );
  const add = useCallback(
    (c: Omit<Comment, "id" | "number">, on: string) => {
      if ((latest.current.all?.length ?? 0) >= COMMENT_LIMITS.count) return void toast({ title: `A version can have ${COMMENT_LIMITS.count} comments`, body: "Delete one to add another.", tone: "bad" });
      let number = 0;
      changeDraft((d) => {
        // The empty one still open is given up for this one.
        const kept = { ...d, comments: (d.comments ?? []).filter((x) => x.number !== latest.current.open || !isEmpty(x) || latest.current.uploads.list.some((u) => u.field === fieldOf(x))) };
        number = highestNumber(kept) + 1;
        return { ...kept, comments: [...kept.comments, { ...c, id: newId(), number }] };
      });
      show(number, on);
    },
    [changeDraft, show, toast],
  );
  const change = useCallback((id: string, fn: (c: Comment) => Partial<Comment>) => changeDraft((d) => ({ ...d, comments: (d.comments ?? []).map((c) => (c.id === id ? { ...c, ...fn(c) } : c)) })), [changeDraft]);
  const remove = useCallback(
    (c: Comment) => {
      if (latest.current.open === c.number) setQuery({ comment: null });
      changeDraft((d) => ({ ...d, comments: (d.comments ?? []).filter((x) => x.id !== c.id), ...(isEmpty(c) ? {} : { lastComment: highestNumber(d) }) }));
      if (isEmpty(c)) return;
      const undo = () => changeDraft((d) => ({ ...d, comments: [...(d.comments ?? []).filter((x) => x.id !== c.id), c].sort((a, b) => a.number - b.number) }));
      toast({ id: `comment-${c.id}`, title: `Comment ${c.number} deleted`, action: { label: "Undo", onSelect: undo } });
    },
    [changeDraft, setQuery, toast],
  );
  const moveAside = useCallback((id: string, by: Point) => setAside((a) => ({ ...a, [id]: by })), []);
  const mark = useCallback((on: boolean) => {
    setMarking(on);
    if (on) setHidden(false);
  }, []);
  const count = useCallback((v: string, s?: string) => list.filter((c) => !isEmpty(c) && c.variation === v && (s === undefined || c.state === s)).length, [list]);

  return useMemo(
    () => (enabled ? { refs, uploads, list, count, marking, setMarking: mark, hidden, setHidden, open: elsewhere ? null : open, show, frame, goTo, target, close, add, change, remove, lit, light, aside, moveAside } : null),
    [enabled, refs, uploads, list, count, marking, mark, hidden, elsewhere, open, show, frame, goTo, target, close, add, change, remove, lit, aside, moveAside],
  );
}

/** Its field among those of the sheet. */
export const fieldOf = (c: Pick<Comment, "id">) => `comment:${c.id}`;
