import { z } from "zod";
import { publicJson as json } from "./public-http";
import type { Market, Level } from "./types";
import { parseMarketUrl } from "./market-url";
import { isBasketballEvent, isBasketballMatchWinner } from "./basketball";

const publicMarketSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  version: z.enum(["v1", "v2"]).optional(),
  icon: z.string().nullish(),
  image: z.string().nullish(),
  slug: z.string(),
  question: z.string(),
  outcomes: z.union([z.string(), z.array(z.string())]),
  outcomePrices: z.union([
    z.string(),
    z.array(z.union([z.string(), z.number()])),
  ]),
  clobTokenIds: z.union([z.string(), z.array(z.string())]).nullish(),
  positionIds: z.union([z.string(), z.array(z.string())]).nullish(),
  endDate: z.string().optional(),
  startDate: z.string().optional(),
  gameStartTime: z.string().nullish(),
  closed: z.boolean().optional(),
  active: z.boolean().optional(),
  acceptingOrders: z.boolean().optional(),
  volume: z.union([z.string(), z.number()]).nullish(),
  volumeNum: z.number().nullish(),
  sportsMarketType: z.string().nullish(),
  groupItemTitle: z.string().nullish(),
  line: z.union([z.string(), z.number()]).nullish(),
});
const eventSchema = z.object({
  slug: z.string(),
  title: z.string(),
  endDate: z.string().optional(),
  closed: z.boolean().optional(),
  markets: z.array(publicMarketSchema).min(1).max(5000),
  tags: z
    .array(
      z.object({ slug: z.string().optional(), label: z.string().optional() }),
    )
    .nullish(),
  live: z.boolean().nullish(),
  ended: z.boolean().nullish(),
  startTime: z.string().nullish(),
  teams: z.array(z.unknown()).nullish(),
  score: z.string().nullish(),
  period: z.string().nullish(),
});
const list = (value: string | unknown[] | undefined): unknown[] => {
  if (value === undefined) return [];
  const parsed = typeof value === "string" ? JSON.parse(value) : value;
  if (!Array.isArray(parsed))
    throw Error("Некорректные данные исходов Polymarket.");
  return parsed;
};
function levels(value: unknown, side: "bids" | "asks"): Level[] {
  const parsed = z
    .array(
      z.object({
        price: z.coerce.number().min(0).max(1),
        size: z.coerce.number().nonnegative(),
      }),
    )
    .safeParse(value);
  return parsed.success
    ? parsed.data
        .map((x) => ({ price: x.price, quantity: x.size }))
        .filter((x) => x.quantity > 0)
        .sort((a, b) =>
          side === "asks" ? a.price - b.price : b.price - a.price,
        )
        .slice(0, 100)
    : [];
}
export async function loadPublicEvent(
  input: string,
  details = true,
  scope: "all" | "catalog" = "all",
) {
  const { eventSlug, marketSlug } = parseMarketUrl(input);
  let requestedMarketSlug = marketSlug;
  const rawEvent = await json(
    `https://gamma-api.polymarket.com/events/slug/${encodeURIComponent(eventSlug)}`,
    true,
  );
  let event;
  if (rawEvent) event = eventSchema.parse(rawEvent);
  else {
    const rawMarket = await json(
      `https://gamma-api.polymarket.com/markets/slug/${encodeURIComponent(marketSlug ?? eventSlug)}`,
      true,
    );
    if (!rawMarket)
      throw Error(
        "Рынок не найден в Polymarket. Проверьте ссылку на конкретное событие или матч.",
      );
    const item = publicMarketSchema.parse(rawMarket);
    requestedMarketSlug ??= item.slug;
    const parent = z
      .object({
        events: z
          .array(z.object({ slug: z.string(), title: z.string() }))
          .optional(),
      })
      .safeParse(rawMarket);
    const parentSlug = parent.success
      ? parent.data.events?.[0]?.slug
      : undefined;
    const parentEvent =
      parentSlug && parentSlug !== eventSlug
        ? await json(
            `https://gamma-api.polymarket.com/events/slug/${encodeURIComponent(parentSlug)}`,
            true,
          )
        : null;
    event = parentEvent
      ? eventSchema.parse(parentEvent)
      : {
          slug: parent.success
            ? (parent.data.events?.[0]?.slug ?? eventSlug)
            : eventSlug,
          title: parent.success
            ? (parent.data.events?.[0]?.title ?? item.question)
            : item.question,
          markets: [item],
        };
  }
  const basketball = isBasketballEvent(
    event.slug,
    "tags" in event ? (event.tags ?? []) : [],
  );
  const matchWinner = (item: z.infer<typeof publicMarketSchema>) =>
    isBasketballMatchWinner({
      slug: item.slug,
      eventSlug: event.slug,
      name: item.question,
      sportsMarketType: item.sportsMarketType ?? undefined,
      groupTitle: item.groupItemTitle ?? undefined,
      outcomes: list(item.outcomes).map((name) => ({ name: String(name) })),
    });
  const winner = basketball ? event.markets.find(matchWinner) : undefined;
  const selected = requestedMarketSlug
    ? event.markets.find((m) => m.slug === requestedMarketSlug)
    : (winner ??
      event.markets.find((m) => m.slug === eventSlug) ??
      event.markets[0]);
  if (!selected)
    throw Error("Указанный рынок не найден внутри этого события Polymarket.");
  if (scope === "catalog" && basketball && !matchWinner(selected))
    throw Error(
      "В баскетболе доступен только победитель матча. Вставьте ссылку на конкретный матч Polymarket, без фор, тоталов и четвертей.",
    );
  const teamSchema = z.object({
    name: z.string(),
    abbreviation: z.string().nullish(),
    logo: z.string().nullish(),
  });
  const main =
    winner ??
    event.markets.find((m) => m.slug === event.slug) ??
    event.markets[0];
  const isSport =
    basketball ||
    /^(?:cs2|lol|dota2|val)-/.test(main.slug) ||
    !!event.teams?.length;
  const rawTeams = (event.teams ?? []).flatMap((raw) => {
    const parsed = teamSchema.safeParse(raw);
    return parsed.success ? [parsed.data] : [];
  });
  const teamNames = isSport
    ? rawTeams.length
      ? rawTeams.map((t) => t.name)
      : list(main.outcomes).map(String)
    : [];
  const teams = await Promise.all(
    teamNames.slice(0, 2).map(async (name) => {
      let team = rawTeams.find(
        (t) => t.name.toLowerCase() === name.toLowerCase(),
      );
      if (details && !team?.logo) {
        try {
          const raw = await json(
            `https://gamma-api.polymarket.com/teams?name=${encodeURIComponent(name)}&limit=10`,
            true,
          );
          const candidates = z.array(teamSchema).safeParse(raw);
          const exact =
            candidates.success &&
            candidates.data.find((t) =>
              [t.name, t.abbreviation].some(
                (value) => value?.toLowerCase() === name.toLowerCase(),
              ),
            );
          if (exact) team = exact;
        } catch {
          /* Team artwork must never block usable market data. */
        }
      }
      return {
        name,
        abbreviation: team?.abbreviation ?? undefined,
        logo: team?.logo?.startsWith("https://") ? team.logo : undefined,
      };
    }),
  );
  const fetchedAt = new Date().toISOString();
  // Preserve event siblings as selectable metadata. Only the chosen market needs books/history.
  const candidates =
    scope === "catalog" && basketball
      ? [selected]
      : [selected, ...event.markets.filter((m) => m.id !== selected.id)].slice(
          0,
          50,
        );
  const markets: Market[] = await Promise.all(
    candidates.map(async (item) => {
      const names = list(item.outcomes).map(String),
        prices = list(item.outcomePrices).map(Number),
        positions = list(item.positionIds ?? undefined),
        tokens = (
          item.version === "v2"
            ? positions
            : list(item.clobTokenIds ?? undefined)
        ).map(String);
      if (
        names.length < 2 ||
        names.length > 50 ||
        prices.length !== names.length ||
        prices.some((x) => !Number.isFinite(x) || x < 0 || x > 1)
      )
        throw Error("Polymarket вернул некорректные цены исходов.");
      const ends = item.endDate ?? event.endDate;
      if (!ends || !Number.isFinite(Date.parse(ends)))
        throw Error("Polymarket не указал дату завершения рынка.");
      const isShort = /-\d+m-\d+$/.test(item.slug);
      const start = item.gameStartTime ?? event.startTime;
      const starts =
        start && Number.isFinite(Date.parse(start))
          ? new Date(start).toISOString()
          : undefined;
      const closed = !!(
        item.closed ||
        event.closed ||
        (isShort && Date.parse(ends) <= Date.now())
      );
      if (
        !closed &&
        (tokens.length !== names.length ||
          tokens.some((id) => !/^\d+$/.test(id)))
      )
        throw Error(
          "Polymarket не вернул торговые идентификаторы исходов для версии этого рынка. Обновите событие перед заявкой.",
        );
      let name = item.question;
      const isEsport = /^(?:cs2|lol|dota2|val)-/.test(item.slug);
      if (isEsport) {
        name = name
          .replace(/^Counter-Strike:\s*/, "CS2: ")
          .replace(/ vs\.? /g, " — ")
          .replace(/ - Map (\d+) Winner/, " · Победитель карты $1")
          .replace(/(\(BO\d\)).*$/, "$1")
          .replace(/^Games Total: O\/U (.+)$/, "Тотал карт: больше / меньше $1")
          .replace(/(?:Game|Map) Handicap:/, "Фора по картам:");
      }
      if (basketball) name = name.replace(/\s+vs\.?\s+/gi, " — ");
      if (/^(Bitcoin|Ethereum|Solana|XRP) Up or Down -/.test(name) && isShort) {
        const minutes = Number(item.slug.match(/-(\d+)m-\d+$/)?.[1] ?? 5);
        const time = (date: number) =>
          new Intl.DateTimeFormat("ru-RU", {
            day: "numeric",
            month: "long",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Europe/Kyiv",
          }).format(date);
        name = `${name.split(" Up or Down")[0]}: выше или ниже · ${time(Date.parse(ends) - minutes * 60000)} — ${time(Date.parse(ends))} (Киев)`;
      }
      const outcomes = await Promise.all(
        names.map(async (label, index) => {
          let bids: Level[] = [],
            asks: Level[] = [],
            history: { time: number; value: number }[] = [];
          if (details && item.id === selected.id && tokens[index]) {
            const end = isShort
                ? Math.min(Date.now(), Date.parse(ends))
                : Date.now(),
              start = Math.max(0, end - (isShort ? 3600e3 : 7 * 86400e3));
            const results = await Promise.allSettled([
              json(
                `https://clob.polymarket.com/book?token_id=${encodeURIComponent(tokens[index])}`,
                true,
              ),
              json(
                `https://clob.polymarket.com/prices-history?market=${encodeURIComponent(tokens[index])}&startTs=${Math.floor(start / 1000)}&endTs=${Math.ceil(end / 1000)}&fidelity=${isShort ? 1 : 30}`,
                true,
              ),
            ]);
            if (results[0].status === "fulfilled" && results[0].value) {
              const book = z
                .object({ bids: z.unknown(), asks: z.unknown() })
                .safeParse(results[0].value);
              if (book.success) {
                bids = levels(book.data.bids, "bids");
                asks = levels(book.data.asks, "asks");
              }
            }
            if (results[1].status === "fulfilled" && results[1].value) {
              const parsed = z
                .object({
                  history: z.array(
                    z.object({
                      t: z.number().nonnegative(),
                      p: z.number().min(0).max(1),
                    }),
                  ),
                })
                .safeParse(results[1].value);
              if (parsed.success)
                history = [
                  ...new Map(
                    parsed.data.history.map((x) => [
                      x.t,
                      { time: x.t * 1000, value: x.p },
                    ]),
                  ).values(),
                ]
                  .sort((a, b) => a.time - b.time)
                  .slice(-10000);
            }
          }
          return {
            id: `pm-outcome-${item.id}-${index}`,
            tokenId: tokens[index],
            name: label,
            price:
              !closed && bids[0] && asks[0] && bids[0].price <= asks[0].price
                ? (bids[0].price + asks[0].price) / 2
                : prices[index],
            initialPrice: history[0]?.value ?? prices[index],
            bids,
            asks,
            history,
          };
        }),
      );
      return {
        id: `pm-${item.id}`,
        version: item.version ?? "v1",
        slug: item.slug,
        eventSlug: event.slug,
        eventTitle: event.title,
        sportsMarketType: item.sportsMarketType ?? undefined,
        groupTitle: item.groupItemTitle ?? undefined,
        line: item.line == null ? undefined : String(item.line),
        teams: teams.length ? teams : undefined,
        score: event.score ?? undefined,
        period: event.period ?? undefined,
        source: "polymarket" as const,
        icon:
          [item.icon, item.image].find((url) => url?.startsWith("https://")) ??
          undefined,
        fetchedAt,
        starts,
        eventState: event.ended
          ? "Ended"
          : event.live
            ? "Live"
            : starts && Date.parse(starts) > Date.now()
              ? "Upcoming"
              : undefined,
        acceptingOrders:
          !closed && item.active !== false && item.acceptingOrders !== false,
        name,
        shortName: isEsport
          ? (() => {
              const teams = event.title
                .replace(/^Counter-Strike:\s*/, "")
                .split(" (BO")[0]
                .replace(/ vs\.? /g, " — ");
              const map = item.slug.match(/-game(\d+)$/);
              return `${map ? `Карта ${map[1]}` : item.slug.includes("total-games") ? "Тотал карт" : item.slug.includes("handicap") ? "Фора по картам" : "Матч"} · ${teams}`;
            })()
          : basketball
            ? `Матч · ${event.title.replace(/\s+vs\.?\s+/gi, " — ")}`
            : name,
        category: isEsport
          ? "Киберспорт"
          : basketball
            ? "Баскетбол"
            : "Polymarket",
        symbol: /bitcoin|btc/i.test(item.question) ? "₿" : isEsport ? "G" : "P",
        color: "#b8a0df",
        ends: new Date(ends).toISOString(),
        status: closed ? ("Closed" as const) : ("Open" as const),
        volumeKnown: item.volumeNum != null || item.volume != null,
        volume: Math.max(0, Number(item.volumeNum ?? item.volume ?? 0) || 0),
        outcomes,
      };
    }),
  );
  return {
    markets,
    selectedId: `pm-${selected.id}`,
    truncated:
      !(scope === "catalog" && basketball) &&
      event.markets.length > candidates.length,
  };
}
