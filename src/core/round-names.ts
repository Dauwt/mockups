/** Round titles without the leading part they share, or that repeats the page's: "Dashboard · Round 2" is "Round 2". */
export function roundNames(page: { title: string; rounds: { title: string }[] }): string[] {
  const parts = page.rounds.map((r) => r.title.split(" · "));
  const same = () => parts.length > 0 && parts.every((p) => p.length > 1 && p[0] === parts[0]![0]) && (parts.length > 1 || parts[0]![0] === page.title);
  while (same()) for (const p of parts) p.shift();
  return parts.map((p) => p.join(" · "));
}
