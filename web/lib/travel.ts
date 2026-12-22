/** Where a link leads compared to where it is: the kind of move a navigation is animated as. */
export type Move = "deeper" | "back" | "across";
export const MOVES: readonly Move[] = ["deeper", "back", "across"];

/** What counts as one place: the variation in a path and the query only change what a round shows. */
export const placeOf = (path: string) => path.replace(/[?#].*$/, "").split("/").filter(Boolean).slice(0, 4).join("/");

/** Home, then projects, sets, and what is inside a set. */
function depth(place: string) {
  if (!place) return 0;
  return place.startsWith("-/") ? 1 : Math.min(3, place.split("/").length);
}

/** `null` when both are the same place, which must not animate. */
export function moveBetween(from: string, to: string): Move | null {
  const [a, b] = [placeOf(from), placeOf(to)];
  if (a === b) return null;
  const by = depth(b) - depth(a);
  return by > 0 ? "deeper" : by < 0 ? "back" : "across";
}
