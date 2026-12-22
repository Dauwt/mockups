/** The places this browser visited last, newest first. */
import { placeOf } from "./travel.ts";

const KEY = "mockups:recent";
const MOST = 12;

export function recentPlaces(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((p) => typeof p === "string") : [];
  } catch {
    return [];
  }
}

export function rememberPlace(path: string) {
  const place = placeOf(path);
  if (!place) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([place, ...recentPlaces().filter((p) => p !== place)].slice(0, MOST)));
  } catch {
    // Storage is off: there are just no recent places.
  }
}
