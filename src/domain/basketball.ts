/** Gamma's basketball tag covers leagues beyond the familiar NBA/WNBA prefixes. */
export function isBasketballEvent(
  slug: string,
  tags: { slug?: string; label?: string }[] = [],
) {
  return (
    /^(?:nba|wnba|ncaab|ncaawb|cbb|cwbb|euroleague|eurocup|basketball)-/i.test(
      slug,
    ) ||
    tags.some(
      (tag) =>
        /^(?:basketball|баскетбол|nba|wnba|ncaab|ncaawb|ncaa basketball|euroleague|eurocup)$/i.test(
          tag.slug ?? "",
        ) || /^(?:basketball|баскетбол)$/i.test(tag.label ?? ""),
    )
  );
}

export function isBasketballMatchWinner(market: {
  slug: string;
  eventSlug?: string;
  name: string;
  sportsMarketType?: string;
  groupTitle?: string;
  outcomes: { name: string }[];
}) {
  const type = (market.sportsMarketType ?? "").toLowerCase();
  if (type && !/^(?:moneyline|match[_-]winner)$/.test(type)) return false;
  const text = `${market.slug} ${market.name} ${market.groupTitle ?? ""}`;
  if (
    /(?:^|[\s:_-])(?:[12]h|h[12]|[1-4]q|q[1-4]|half|quarter|period|player|props?|rebounds?|assists?|points|spreads?|totals?|handicap)(?:[\s:_-]|$)/i.test(
      text,
    )
  )
    return false;
  if (
    market.outcomes.length !== 2 ||
    market.outcomes.some((o) =>
      /^(?:yes|no|over|under|да|нет)$/i.test(o.name.trim()),
    ) ||
    market.outcomes[0].name.toLowerCase() ===
      market.outcomes[1].name.toLowerCase()
  )
    return false;
  return (
    !!type ||
    (market.slug === (market.eventSlug ?? market.slug) &&
      /-\d{4}-\d{2}-\d{2}$/.test(market.slug))
  );
}
