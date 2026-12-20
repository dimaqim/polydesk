export const executionSports = {
  cs2: { label: "Counter-Strike", icon: "/game-logos/counterstrike.svg" },
  dota: { label: "Dota 2", icon: "/game-logos/dota2.svg" },
  other: { label: "Другие", icon: "" },
} as const;
export type ExecutionSport = keyof typeof executionSports;

export function executionSport(slug: string, title: string): ExecutionSport {
  if (/^cs2?-/i.test(slug) || /^(counter-strike|cs2)\s*:/i.test(title))
    return "cs2";
  if (/^dota2?-/i.test(slug) || /^dota\s*2?\s*:/i.test(title)) return "dota";
  return "other";
}

export function executionMatchTitle(title: string) {
  return title
    .replace(/^(?:Counter-Strike|CS2|Dota\s*2?)\s*:\s*/i, "")
    .replace(/\s*\(BO\d+\).*$/i, "")
    .replace(/\s+(?:vs\.?|versus)\s+/gi, " — ");
}
