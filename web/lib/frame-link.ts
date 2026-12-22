/**
 * What the viewer asks a framed mockup about its elements (CONTRACT.md §6). A mockup can answer anything, so an answer
 * counts once, only for a question that is open, and only after `src/core/comment.ts` checked it. No React, so it can be
 * tested.
 */
import { readFound, readGlimpse, readPlaces, type Box, type Found, type Glimpse, type Places, type Point, type Tracked } from "../../src/core/comment.ts";

type Post = (message: Record<string, unknown>) => void;
type Data = Record<string, unknown>;

/** A mockup that doesn't answer by then won't. */
const PATIENCE = 1500;

export class FrameLink {
  #post: Post | null = null;
  #next = 1;
  #open = new Map<number, (data: Data | null) => void>();
  #tracked: { id: number; items: Tracked[]; onPlaces: (places: Places) => void } | null = null;
  #reveal: number | null = null;

  /** The mockup is there, maybe as another page than before. */
  connect(post: Post) {
    this.#post = post;
    this.#settle();
    this.#sendTracked();
  }
  close() {
    this.#post = null;
    this.#settle();
  }
  #settle() {
    for (const answer of this.#open.values()) answer(null);
    this.#open.clear();
  }

  /** Takes a message of the frame. False when it isn't one of these. */
  receive(data: Data): boolean {
    if (data.type === "mk:element") {
      const answer = typeof data.id === "number" ? this.#open.get(data.id) : undefined;
      this.#open.delete(data.id as number);
      answer?.(data);
      return true;
    }
    if (data.type !== "mk:places") return false;
    const asked = this.#tracked;
    if (!asked || data.id !== asked.id) return true;
    const places = readPlaces(data, asked.items.length);
    if (!places) return true;
    asked.onPlaces(places);
    if (this.#reveal !== null && places.places[this.#reveal]) this.#reveal = null;
    return true;
  }

  #ask(question: Data): Promise<Data | null> {
    const post = this.#post;
    if (!post) return Promise.resolve(null);
    const id = this.#next++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.#open.delete(id);
        resolve(null);
      }, PATIENCE);
      this.#open.set(id, (data) => {
        clearTimeout(timer);
        resolve(data);
      });
      post({ ...question, type: "mk:inspect", id });
    });
  }
  /** What is at a point of the viewport, for outlining it. */
  async glimpse(at: Point | Box): Promise<Glimpse | null> {
    const data = await this.#ask({ ...at, full: false });
    return data && readGlimpse(data);
  }
  /** Everything a comment keeps about it. */
  async inspect(at: Point | Box): Promise<Found | null> {
    const data = await this.#ask({ ...at, full: true });
    return data && readFound(data);
  }

  /** Follows elements until it is called again. `onPlaces` hears where they are, in this order, whenever that changes. */
  track(items: Tracked[], onPlaces: (places: Places) => void) {
    if (!items.length && !this.#tracked?.items.length) return;
    this.#tracked = { id: this.#next++, items, onPlaces };
    this.#reveal = null;
    this.#sendTracked();
  }
  /** Scrolls to a followed element, now or once the mockup has it. */
  reveal(index: number) {
    this.#reveal = index;
    this.#sendReveal();
  }
  #sendTracked() {
    if (!this.#tracked) return;
    const { id, items } = this.#tracked;
    this.#post?.({ type: "mk:track", id, items });
    this.#sendReveal();
  }
  #sendReveal() {
    if (this.#tracked && this.#reveal !== null) this.#post?.({ type: "mk:reveal", id: this.#tracked.id, index: this.#reveal });
  }
}
