import type { Market } from "./types";
import { isBasketballEvent, isBasketballMatchWinner } from "./basketball";
export const marketSections = [
  "Матч",
  "Карты",
  "Форы",
  "Тоталы",
  "Другие",
] as const;
export type MarketSection = (typeof marketSections)[number];
export const eventKey = (market: Market) => market.eventSlug ?? market.slug;
export const marketHref = (market: Market) =>
  `https://polymarket.com/event/${eventKey(market)}${eventKey(market) === market.slug ? "" : `/${market.slug}`}`;
export function eventTitle(market: Market) {
  if (/-\d+m-\d+$/.test(market.slug)) return market.name;
  const title = (
    market.eventTitle ??
    market.shortName.split(" · ").at(-1) ??
    market.name
  )
    .replace(/^Counter-Strike:\s*/i, "CS2: ")
    .replace(/\s+vs\.?\s+/gi, " — ");
  return market.category === "Киберспорт"
    ? title.split(/\s+\(BO\d+\)/i)[0]
    : title;
}
export function marketSection(market: Market): MarketSection {
  const text =
    `${market.sportsMarketType ?? ""} ${market.slug} ${market.name}`.toLowerCase();
  if (/total|тотал|\bo\/u\b/.test(text)) return "Тоталы";
  if (/handicap|spread|фора/.test(text)) return "Форы";
  if (/(?:game|map)[-_ ]?\d|карты? \d/.test(text)) return "Карты";
  return market.category === "Киберспорт" ||
    market.category === "Баскетбол" ||
    /moneyline|match.winner/.test(text)
    ? "Матч"
    : "Другие";
}
/** Only a match winner and individual map/game winners belong in this esports workspace. */
export function isRequestedMarket(market: Market) {
  if (market.category === "Баскетбол" || isBasketballEvent(eventKey(market)))
    return isBasketballMatchWinner(market);
  if (market.category !== "Киберспорт") return true;
  const type = (market.sportsMarketType ?? "").toLowerCase();
  const slug = market.slug.toLowerCase();
  if (
    /handicap|spread|total|round|exact.score|correct.score|scoreline|both.teams|first.blood|kill|frag|race.to/.test(
      type,
    )
  )
    return false;
  if (
    /(?:^|-)(?:handicap|spread|total|round|rounds|exact-score|correct-score|kills?|frags?)(?:-|$)/.test(
      slug,
    )
  )
    return false;
  if (/moneyline|match.winner|map.winner|game.winner/.test(type)) return true;
  if (market.slug === eventKey(market)) return true;
  if (
    /-(?:map|game)[-_]?\d+(?:-winner)?$/i.test(slug) ||
    /\b(?:map|game)\s*\d+\s*winner|карт[аы] \d+.*побед/i.test(market.name)
  )
    return true;
  return false;
}
export function marketLabel(market: Market) {
  const section = marketSection(market);
  const map = `${market.slug} ${market.name}`.match(
    /(?:game|map)[-_ ]?(\d+)|карт[аы] (\d+)/i,
  );
  const prefix = map ? `Карта ${map[1] ?? map[2]} · ` : "";
  const line =
    market.line ??
    market.groupTitle?.match(/[+-]?\d+(?:\.\d+)?/)?.[0] ??
    market.name.match(/(?:O\/U|[+-])\s*(\d+(?:\.\d+)?)/)?.[0];
  if (section === "Матч") return "Победитель матча";
  if (section === "Карты") return `${prefix}Победитель`;
  if (section === "Форы") {
    const first = market.outcomes[0]?.name;
    const team =
      first && !/^(yes|no|over|under|up|down)$/i.test(first)
        ? first
        : undefined;
    const condition = [team, line].filter(Boolean).join(" ");
    return `${prefix}${/round|раунд/i.test(market.name) ? "Фора по раундам" : "Фора по картам"}${condition ? ` · ${condition}` : ""}`;
  }
  if (section === "Тоталы")
    return `${prefix}${/round|раунд/i.test(market.name) ? "Тотал раундов" : "Тотал карт"}${line ? ` · ${line}` : ""}`;
  return market.shortName;
}
export function groupMarkets(markets: Market[], search = "") {
  const groups = new Map<
    string,
    { key: string; title: string; markets: Market[] }
  >();
  for (const market of markets.filter(isRequestedMarket)) {
    const key = eventKey(market),
      title = eventTitle(market);
    if (
      search &&
      !`${title} ${market.name} ${marketLabel(market)}`
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    )
      continue;
    const group = groups.get(key) ?? { key, title, markets: [] };
    group.markets.push(market);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    markets: group.markets.sort(
      (a, b) =>
        marketSections.indexOf(marketSection(a)) -
          marketSections.indexOf(marketSection(b)) ||
        marketLabel(a).localeCompare(marketLabel(b), "ru", { numeric: true }),
    ),
  }));
}
