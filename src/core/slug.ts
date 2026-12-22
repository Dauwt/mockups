/** Ids made from names. No Node imports: the UI uses it too. */
/** Project and set ids become one DNS label together (`<project>--<set>.localhost`), so each stays short. */
export const MAX_ID = 30;

/** "Coração da cidade" → "coracao-da-cidade" */
export function slug(text: string): string {
  const s = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_ID)
    .replace(/-+$/, "");
  return s || "untitled";
}
