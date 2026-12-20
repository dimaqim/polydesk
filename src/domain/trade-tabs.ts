import { eventKey, eventTitle, groupMarkets } from "./market-groups";
import type { Market } from "./types";
export const MAX_MATCH_TABS = 10;
export function matchTabs(markets: Market[], saved?: string[]) {
  const groups = groupMarkets(markets);
  const keys = saved ?? groups.map((g) => g.key).slice(0, MAX_MATCH_TABS);
  return [...new Set(keys)].slice(0, MAX_MATCH_TABS).flatMap((key) => {
    const group = groups.find((g) => g.key === key);
    if (!group) return [];
    const market = group.markets[0];
    const sport = /^cs2-/i.test(key)
      ? "CS2"
      : /^dota2-/i.test(key)
        ? "Dota 2"
        : /^lol-/i.test(key)
          ? "LoL"
          : /^val-/i.test(key)
            ? "Valorant"
            : market.category;
    const title =
      market.teams?.length === 2
        ? market.teams.map((t) => t.name).join(" — ")
        : eventTitle(market).replace(
            /^(?:CS2|Dota ?2?|Counter-Strike):\s*/i,
            "",
          );
    return [{ key, market, title, sport }];
  });
}
export function appendMatchTab(keys: string[], market: Market) {
  const key = eventKey(market);
  if (keys.includes(key)) return keys;
  if (keys.length >= MAX_MATCH_TABS)
    throw Error(
      "Открыто 10 матчей. Закройте одну вкладку, чтобы добавить ещё.",
    );
  return [...keys, key];
}
