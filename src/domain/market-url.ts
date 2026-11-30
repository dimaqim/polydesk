/** Normalize links copied from event, market, sports and esports pages. */
export function parseMarketUrl(input: string) {
  const text = input.trim();
  const candidate = /^(?:www\.)?polymarket\.com\//i.test(text)
    ? `https://${text}`
    : text;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw Error("Вставьте ссылку на рынок Polymarket.");
  }
  if (
    url.protocol !== "https:" ||
    !["polymarket.com", "www.polymarket.com"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port
  )
    throw Error(
      "Используйте ссылку Polymarket на событие, спорт или киберспорт.",
    );
  const parts = url.pathname.split("/").filter(Boolean);
  if (/^[a-z]{2}(?:-[a-z]{2})?$/i.test(parts[0] ?? "")) parts.shift();
  const section = parts.shift();
  if (
    !section ||
    !["event", "market", "markets", "sports", "esports"].includes(section)
  )
    throw Error(
      "Эта ссылка не ведёт к рынку Polymarket. Подойдут страницы событий, спорта и киберспорта.",
    );
  const valid = (slug: string) => /^[a-z0-9][a-z0-9-]{0,199}$/i.test(slug);
  let eventSlug: string, marketSlug: string | undefined;
  if (section === "sports" || section === "esports") {
    if (
      parts.length < 2 ||
      /^(?:games|hub|props|live|futures)$/i.test(parts.at(-1) ?? "")
    )
      throw Error(
        "Это общий раздел. Откройте конкретный матч и скопируйте его ссылку.",
      );
    eventSlug = parts.at(-1)!;
    if (!valid(eventSlug)) throw Error("Не удалось определить матч из ссылки.");
  } else {
    if (parts.length < 1 || parts.length > 2 || parts.some((x) => !valid(x)))
      throw Error("Проверьте ссылку на событие Polymarket.");
    [eventSlug, marketSlug] = parts;
  }
  return {
    eventSlug,
    marketSlug,
    canonicalUrl: `https://polymarket.com/event/${eventSlug}${marketSlug ? `/${marketSlug}` : ""}`,
  };
}
