import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMarketUrl } from "../src/domain/market-url";
import { findMarket } from "../src/domain/portfolio";
import { seed } from "./fixtures/workspace";
import { migrate } from "../src/domain/persistence";
import { loadPublicEvent } from "../src/domain/public-market";
import { addressLookup } from "../src/domain/public-http";
import type { lookup } from "node:dns";
vi.mock("undici", () => ({
  Agent: class {},
  fetch: (url: string, init?: RequestInit) => globalThis.fetch(url, init),
}));
afterEach(() => vi.unstubAllGlobals());
const market = (id = "42", slug = "btc-updown-5m-1795883400") => ({
  id,
  slug,
  question: "Bitcoin Up or Down - November 28",
  endDate: "2026-11-28T16:35:00Z",
  outcomes: '["Up","Down"]',
  outcomePrices: '["0","1"]',
  clobTokenIds: '["123","456"]',
  closed: true,
});
const event = (markets = [market()]) => ({
  slug: "btc-updown-5m-1795883400",
  title: "Bitcoin",
  markets,
});
function mockPublicData(data = event()) {
  const request = vi.fn(async (url: string) => {
    if (url.includes("gamma-api")) return Response.json(data);
    if (url.includes("/book?"))
      return Response.json({ error: "No orderbook" }, { status: 404 });
    return Response.json({
      history: [
        { t: 1795883400, p: 0.42 },
        { t: 1795883460, p: 0.38 },
      ],
    });
  });
  vi.stubGlobal("fetch", request);
  return request;
}
describe("Polymarket URL and public data boundary", () => {
  it("accepts localized paths, whitespace, trailing slash, queries and event submarkets", () => {
    expect(
      parseMarketUrl(
        " https://www.polymarket.com/ru/event/bitcoin/example-market/?tid=123 ",
      ),
    ).toEqual({
      eventSlug: "bitcoin",
      marketSlug: "example-market",
      canonicalUrl: "https://polymarket.com/event/bitcoin/example-market",
    });
    expect(
      parseMarketUrl("https://polymarket.com/pt-BR/event/test").eventSlug,
    ).toBe("test");
    for (const slug of ["cs2-mouzn-hon1-2026-11-28", "cs2-maybe-lt-2026-11-28"])
      expect(
        parseMarketUrl(
          `https://polymarket.com/ru/esports/cs2/cct-europe/${slug}`,
        ).eventSlug,
      ).toBe(slug);
    expect(
      parseMarketUrl("polymarket.com/sports/epl/epl-mun-bre-2026-11-28")
        .eventSlug,
    ).toBe("epl-mun-bre-2026-11-28");
    expect(
      parseMarketUrl(
        "https://polymarket.com/ru/sports/nba/nba-lac-gsw-2026-11-29?foo=bar",
      ).eventSlug,
    ).toBe("nba-lac-gsw-2026-11-29");
    for (const url of [
      "https://polymarket.com/sports/nba/games",
      "https://polymarket.com/sports/basketball/games",
    ])
      expect(() => parseMarketUrl(url)).toThrow("конкретный матч");
  });
  it("does not forward arbitrary hosts, credentials, protocols or paths", () => {
    for (const url of [
      "http://polymarket.com/event/x",
      "https://polymarket.com.evil.test/event/x",
      "https://user:pass@polymarket.com/event/x",
      "https://polymarket.com:444/event/x",
      "https://polymarket.com/ru/profile/x",
      "https://polymarket.com/event/x/extra/path",
    ])
      expect(() => parseMarketUrl(url)).toThrow();
  });
  it("resolves localized links for existing demo markets without fetching", () => {
    const state = seed();
    expect(
      findMarket(
        `https://polymarket.com/ru/event/${state.markets[0].slug}?foo=bar`,
        state,
      ).id,
    ).toBe("btc");
  });
  it("preserves resolved 0/1 prices and real history without manufacturing a missing book", async () => {
    mockPublicData();
    const result = await loadPublicEvent(
      "https://polymarket.com/ru/event/btc-updown-5m-1795883400",
    );
    const m = result.markets[0];
    expect(m.status).toBe("Closed");
    expect(m.source).toBe("polymarket");
    expect(m.name).toContain("выше или ниже");
    expect(m.outcomes.map((o) => o.price)).toEqual([0, 1]);
    expect(m.outcomes[0].bids).toEqual([]);
    expect(m.outcomes[0].asks).toEqual([]);
    expect(m.outcomes[0].history.map((x) => x.value)).toEqual([0.42, 0.38]);
    const state = seed();
    state.markets.push(m);
    expect(migrate(JSON.parse(JSON.stringify(state))).markets.at(-1)).toEqual(
      m,
    );
  });
  it("selects a linked child market rather than silently opening the first", async () => {
    mockPublicData(event([market(), market("43", "other-market")]));
    const result = await loadPublicEvent(
      "https://polymarket.com/event/btc-updown-5m-1795883400/other-market",
    );
    expect(result.selectedId).toBe("pm-43");
    expect(result.markets[0].slug).toBe("other-market");
    expect(result.markets[1].outcomes[0].history).toEqual([]);
  });
  it("rejects nonexistent child markets and malformed upstream prices", async () => {
    mockPublicData();
    await expect(
      loadPublicEvent(
        "https://polymarket.com/event/btc-updown-5m-1795883400/missing",
      ),
    ).rejects.toThrow("не найден");
    mockPublicData(event([{ ...market(), outcomePrices: '["-1","2"]' }]));
    await expect(
      loadPublicEvent("https://polymarket.com/event/btc-updown-5m-1795883400"),
    ).rejects.toThrow("некорректные цены");
  });
  it("retries a transient connection failure but does not retry a 404 as another market", async () => {
    const request = mockPublicData();
    request.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(
      loadPublicEvent("https://polymarket.com/event/btc-updown-5m-1795883400"),
    ).resolves.toHaveProperty("selectedId", "pm-42");
    request.mockReset().mockResolvedValue(Response.json({}, { status: 404 }));
    await expect(
      loadPublicEvent("https://polymarket.com/event/not-found"),
    ).rejects.toThrow("Рынок не найден");
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("tries different DNS addresses even when the resolver changes their order", () => {
    const addresses = [
      { address: "192.0.2.3", family: 4 },
      { address: "192.0.2.1", family: 4 },
      { address: "192.0.2.2", family: 4 },
      { address: "2600:9000::1", family: 6 },
      { address: "2600:9000::2", family: 6 },
    ];
    const resolve = vi.fn((_host, _options, cb) =>
      cb(null, [...addresses].reverse()),
    ) as unknown as typeof lookup;
    const tried: string[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      addressLookup(attempt, resolve)(
        "gamma-api.polymarket.com",
        { all: true },
        (error, result) => {
          expect(error).toBeNull();
          expect(Array.isArray(result)).toBe(true);
          if (Array.isArray(result)) tried.push(result[0].address);
        },
      );
      addresses.reverse();
    }
    expect(new Set(tried).size).toBe(3);
    expect(tried.every((address) => !address.includes(":"))).toBe(true);
    expect(resolve).toHaveBeenCalledWith(
      "gamma-api.polymarket.com",
      { all: true, family: 4 },
      expect.any(Function),
    );
  });
  it("opens event metadata without waiting for book or history requests", async () => {
    const request = mockPublicData();
    const result = await loadPublicEvent(
      "https://polymarket.com/event/btc-updown-5m-1795883400",
      false,
    );
    expect(result.selectedId).toBe("pm-42");
    expect(result.markets[0].outcomes[0].history).toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("preserves real team artwork and distinct handicap lines across persistence", async () => {
    const item = {
      ...market("105", "cs2-alpha-beta-handicap"),
      sportsMarketType: "map_handicap",
      groupItemTitle: "Alpha -1.5",
      line: -1.5,
    };
    mockPublicData({
      ...event([item]),
      title: "Alpha vs. Beta",
      teams: [
        { name: "Alpha", logo: "https://example.com/alpha.png" },
        { name: "Beta", logo: "https://example.com/beta.png" },
      ],
    } as ReturnType<typeof event>);
    const result = await loadPublicEvent(
      "https://polymarket.com/event/cs2-alpha-beta-handicap",
      false,
    );
    expect(result.markets[0]).toMatchObject({
      eventTitle: "Alpha vs. Beta",
      line: "-1.5",
      teams: [
        { name: "Alpha", logo: "https://example.com/alpha.png" },
        { name: "Beta", logo: "https://example.com/beta.png" },
      ],
    });
    expect(
      migrate({
        ...seed(),
        markets: [...seed().markets, ...result.markets],
      }).markets.at(-1)?.teams?.[0].logo,
    ).toBe("https://example.com/alpha.png");
  });
  it("keeps live sports open beyond their planned end when Polymarket still accepts orders", async () => {
    const m = {
      ...market("99", "cs2-live-match"),
      closed: false,
      active: true,
      acceptingOrders: true,
      outcomePrices: '["0.4","0.6"]',
      gameStartTime: "2026-01-01T10:00:00Z",
    };
    mockPublicData({ ...event([m]), slug: m.slug, live: true } as ReturnType<
      typeof event
    >);
    const result = await loadPublicEvent(
      `https://polymarket.com/ru/esports/cs2/cct-europe/${m.slug}`,
    );
    expect(result.markets[0]).toMatchObject({
      status: "Open",
      eventState: "Live",
      acceptingOrders: true,
    });
    expect(
      migrate({
        ...seed(),
        markets: [...seed().markets, result.markets[0]],
      }).markets.at(-1),
    ).toEqual(result.markets[0]);
  });
  it("loads upcoming events and distinguishes paused order taking from a closed market", async () => {
    const m = {
      ...market("100", "cs2-upcoming-match"),
      closed: false,
      active: true,
      acceptingOrders: false,
      outcomePrices: '["0.4","0.6"]',
      endDate: "2099-12-01T00:00:00Z",
      gameStartTime: "2099-11-30T18:00:00Z",
    };
    mockPublicData(event([m]));
    const result = await loadPublicEvent(
      `https://polymarket.com/event/${m.slug}`,
    );
    expect(result.markets[0]).toMatchObject({
      status: "Open",
      eventState: "Upcoming",
      acceptingOrders: false,
      starts: "2099-11-30T18:00:00.000Z",
    });
  });
  it("uses the fresh book midpoint for an open market and tolerates unavailable history", async () => {
    const m = {
      ...market("101", "cs2-test"),
      closed: false,
      acceptingOrders: true,
      outcomePrices: '["0.4","0.6"]',
    };
    const request = mockPublicData(event([m]));
    request.mockImplementation(async (url: string) =>
      url.includes("gamma-api")
        ? Response.json(event([m]))
        : url.includes("/book?")
          ? Response.json({
              bids: [{ price: "0.7", size: "50" }],
              asks: [{ price: "0.8", size: "40" }],
            })
          : Response.json({}, { status: 503 }),
    );
    const result = await loadPublicEvent(
      `https://polymarket.com/event/${m.slug}`,
    );
    expect(result.markets[0].outcomes[0].price).toBe(0.75);
    expect(result.markets[0].outcomes[0].history).toEqual([]);
  });
});

describe("Basketball catalog", () => {
  it("follows a direct market's authoritative parent to recover basketball tags and team metadata", async () => {
    const parentSlug = "international-alpha-beta-2026-11-30",
      childSlug = parentSlug + "-moneyline";
    const main = {
      ...market("920", childSlug),
      question: "Alpha vs. Beta",
      sportsMarketType: "moneyline",
      outcomes: '["Alpha","Beta"]',
    };
    const request = mockPublicData();
    request.mockImplementation(async (url: string) => {
      if (url.endsWith("/events/slug/" + childSlug))
        return Response.json({}, { status: 404 });
      if (url.endsWith("/markets/slug/" + childSlug))
        return Response.json({
          ...main,
          events: [{ slug: parentSlug, title: main.question }],
        });
      return Response.json({
        ...event([main]),
        slug: parentSlug,
        title: main.question,
        tags: [{ slug: "basketball" }],
        teams: [
          { name: "Alpha", logo: "https://example.com/alpha.png" },
          { name: "Beta" },
        ],
      });
    });
    const result = await loadPublicEvent(
      `https://polymarket.com/market/${childSlug}`,
      false,
      "catalog",
    );
    expect(result.markets[0]).toMatchObject({
      category: "Баскетбол",
      eventSlug: parentSlug,
    });
    expect(result.markets[0].teams?.[0].logo).toBe(
      "https://example.com/alpha.png",
    );
    expect(request).toHaveBeenCalledTimes(3);
  });
  it("loads a moneyline beyond 500 sibling props, keeps exact team tokens/artwork and returns only the full-game winner", async () => {
    const slug = "nba-lac-gsw-2026-11-29";
    const game = {
      ...market("7058837", slug),
      question: "Clippers vs. Warriors",
      closed: false,
      endDate: "2099-12-01T00:00:00Z",
      sportsMarketType: "moneyline",
      outcomes: '["Clippers","Warriors"]',
      outcomePrices: '["0.43","0.57"]',
    };
    const props = Array.from({ length: 512 }, (_, i) => ({
      ...game,
      id: String(i),
      slug: slug + "-total-" + i,
      sportsMarketType: "totals",
    }));
    mockPublicData({
      ...event([...props, game]),
      slug,
      title: game.question,
      tags: [{ slug: "basketball", label: "Basketball" }],
      teams: [
        { name: "Clippers", logo: "https://example.com/clippers.png" },
        { name: "Warriors", logo: "https://example.com/warriors.png" },
      ],
    } as ReturnType<typeof event>);
    const result = await loadPublicEvent(
      `https://polymarket.com/sports/nba/${slug}`,
      false,
      "catalog",
    );
    expect(result.selectedId).toBe("pm-7058837");
    expect(result.truncated).toBe(false);
    expect(result.markets).toHaveLength(1);
    expect(result.markets[0]).toMatchObject({
      category: "Баскетбол",
      sportsMarketType: "moneyline",
      name: "Clippers — Warriors",
      acceptingOrders: true,
    });
    expect(result.markets[0].outcomes.map((o) => [o.name, o.tokenId])).toEqual([
      ["Clippers", "123"],
      ["Warriors", "456"],
    ]);
    expect(result.markets[0].teams?.[0].logo).toBe(
      "https://example.com/clippers.png",
    );
    expect(
      migrate({
        ...seed(),
        markets: [...seed().markets, ...result.markets],
      }).markets.at(-1),
    ).toEqual(result.markets[0]);
    await expect(
      loadPublicEvent(
        `https://polymarket.com/event/${slug}/${props[0].slug}`,
        false,
        "catalog",
      ),
    ).rejects.toThrow("только победитель матча");
    const historical = await loadPublicEvent(
      `https://polymarket.com/event/${slug}/${props[0].slug}`,
      false,
    );
    expect(historical.markets[0].slug).toBe(props[0].slug);
  });
  it("recognizes other basketball leagues from Gamma tags and excludes a quarter even when its type says moneyline", async () => {
    const slug = "international-alpha-beta-2026-11-30";
    const main = {
      ...market("900", slug),
      question: "Alpha vs. Beta",
      sportsMarketType: "moneyline",
      outcomes: '["Alpha","Beta"]',
    };
    const quarter = {
      ...main,
      id: "901",
      slug: slug + "-q1",
      question: "Alpha vs. Beta: First Quarter",
    };
    mockPublicData({
      ...event([quarter, main]),
      slug,
      title: main.question,
      tags: [{ slug: "basketball" }],
    } as ReturnType<typeof event>);
    const result = await loadPublicEvent(
      `https://polymarket.com/event/${slug}`,
      false,
      "catalog",
    );
    expect(result.markets).toHaveLength(1);
    expect(result.selectedId).toBe("pm-900");
    expect(result.markets[0].category).toBe("Баскетбол");
  });
});

describe("Protocol V2 assets", () => {
  it("uses position IDs when supplied by Gamma", async () => {
    const raw = { ...market(), version: "v2", positionIds: '["789","987"]' };
    mockPublicData(event([raw]));
    const result = await loadPublicEvent(
      "https://polymarket.com/event/btc-updown-5m-1795883400",
      false,
    );
    expect(result.markets[0].outcomes.map((o) => o.tokenId)).toEqual([
      "789",
      "987",
    ]);
  });
  it("keeps V1 token IDs when the V2 array is empty", async () => {
    const raw = { ...market(), positionIds: "[]" };
    mockPublicData(event([raw]));
    const result = await loadPublicEvent(
      "https://polymarket.com/event/btc-updown-5m-1795883400",
      false,
    );
    expect(result.markets[0].outcomes.map((o) => o.tokenId)).toEqual([
      "123",
      "456",
    ]);
  });
  it("uses CTF clobTokenIds for v1 even when positionIds are also populated", async () => {
    const raw = { ...market(), version: "v1", positionIds: '["789","987"]' };
    mockPublicData(event([raw]));
    const result = await loadPublicEvent(
      "https://polymarket.com/event/btc-updown-5m-1795883400",
      false,
    );
    expect(result.markets[0].version).toBe("v1");
    expect(result.markets[0].outcomes.map((o) => o.tokenId)).toEqual([
      "123",
      "456",
    ]);
  });
});
