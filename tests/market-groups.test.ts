import { describe, expect, it } from "vitest";
import {
  groupMarkets,
  marketLabel,
  marketSection,
  marketHref,
  isRequestedMarket,
} from "../src/domain/market-groups";
import { seed } from "./fixtures/workspace";
import type { Market } from "../src/domain/types";
const market = (slug: string, extra: Partial<Market> = {}): Market => ({
  ...seed().markets[0],
  id: slug,
  slug,
  eventSlug: "cs2-alpha-beta",
  eventTitle: "Counter-Strike: Alpha vs. Beta",
  category: "Киберспорт",
  name: slug,
  ...extra,
});
describe("event market organization", () => {
  it("links to the parent event or an exact child market on Polymarket", () => {
    expect(marketHref(market("cs2-alpha-beta"))).toBe(
      "https://polymarket.com/event/cs2-alpha-beta",
    );
    expect(marketHref(market("cs2-alpha-beta-game1"))).toBe(
      "https://polymarket.com/event/cs2-alpha-beta/cs2-alpha-beta-game1",
    );
  });
  it("keeps matches separate and puts their markets into a deterministic numeric order", () => {
    const groups = groupMarkets([
      market("cs2-alpha-beta-game10"),
      market("other", { eventSlug: "other", eventTitle: "Other" }),
      market("cs2-alpha-beta-game2"),
      market("cs2-alpha-beta"),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].title).toBe("CS2: Alpha — Beta");
    expect(groups[0].markets.map((item) => item.slug)).toEqual([
      "cs2-alpha-beta",
      "cs2-alpha-beta-game2",
      "cs2-alpha-beta-game10",
    ]);
  });
  it("distinguishes map winners, handicap lines and totals, including round markets", () => {
    expect(marketSection(market("cs2-alpha-beta-game1"))).toBe("Карты");
    expect(
      marketLabel(market("cs2-alpha-beta-handicap", { line: "-1.5" })),
    ).toBe("Фора по картам · -1.5");
    expect(
      marketLabel(
        market("cs2-alpha-beta-map2-rounds-handicap", {
          name: "Map 2 Rounds Handicap",
          line: "+2.5",
        }),
      ),
    ).toBe("Карта 2 · Фора по раундам · +2.5");
    expect(
      marketLabel(market("cs2-alpha-beta-total-games", { line: "2.5" })),
    ).toBe("Тотал карт · 2.5");
  });
  it("searches the event and localized market labels while retaining event boundaries", () => {
    expect(
      groupMarkets(
        [market("cs2-alpha-beta-game1"), market("cs2-alpha-beta-handicap")],
        "карта 1",
      )[0].markets,
    ).toHaveLength(1);
    expect(groupMarkets([market("cs2-alpha-beta-game1")], "BETA")).toHaveLength(
      1,
    );
    expect(groupMarkets([market("cs2-alpha-beta-game1")], "missing")).toEqual(
      [],
    );
  });
  it("distinguishes opposite team handicaps with the same numeric line", () => {
    const base = market("cs2-alpha-beta-handicap", { line: "-1.5" });
    const first = {
      ...base,
      outcomes: base.outcomes.map((outcome, index) => ({
        ...outcome,
        name: index ? "Beta" : "Alpha",
      })),
    };
    const second = {
      ...base,
      outcomes: base.outcomes.map((outcome, index) => ({
        ...outcome,
        name: index ? "Alpha" : "Beta",
      })),
    };
    expect(marketLabel(first)).toBe("Фора по картам · Alpha -1.5");
    expect(marketLabel(second)).toBe("Фора по картам · Beta -1.5");
  });
});

describe("Esports winner-only scope", () => {
  it("shows only a match and individual map winners", () => {
    const rows = [
      market("cs2-alpha-beta"),
      market("cs2-alpha-beta-game1"),
      market("cs2-alpha-beta-map2-winner"),
      market("cs2-alpha-beta-map3", { sportsMarketType: "child_moneyline" }),
      market("cs2-alpha-beta-handicap", { sportsMarketType: "moneyline" }),
      market("cs2-alpha-beta-total-games"),
      market("cs2-alpha-beta-map1-round-winner"),
      market("cs2-alpha-beta-exact-score"),
      market("cs2-alpha-beta-special"),
    ];
    expect(rows.filter(isRequestedMarket).map((m) => m.slug)).toEqual(
      rows.slice(0, 4).map((m) => m.slug),
    );
    expect(groupMarkets(rows)[0].markets).toHaveLength(4);
  });
  it("retains other categories and separates matches", () => {
    expect(
      isRequestedMarket(market("btc-special", { category: "Криптовалюты" })),
    ).toBe(true);
    expect(
      groupMarkets([
        market("cs2-alpha-beta"),
        market("cs2-other", { eventSlug: "cs2-other" }),
      ]),
    ).toHaveLength(2);
  });
});

describe("Basketball match winner only", () => {
  it("keeps the full-game moneyline and excludes props, periods, spreads and totals, including old saved NBA metadata", () => {
    const slug = "nba-lac-gsw-2026-11-29";
    const game = market(slug, {
      eventSlug: slug,
      eventTitle: "Clippers vs. Warriors",
      name: "Clippers vs. Warriors",
      category: "Баскетбол",
      sportsMarketType: "moneyline",
      outcomes: market(slug).outcomes.map((o, i) => ({
        ...o,
        name: i ? "Warriors" : "Clippers",
      })),
    });
    const others = [
      { slug: slug + "-spread-home-4pt5", sportsMarketType: "spreads" },
      { slug: slug + "-total-215pt5", sportsMarketType: "totals" },
      { slug: slug + "-1h-moneyline", sportsMarketType: "moneyline" },
      { slug: slug + "-q1", sportsMarketType: "child_moneyline" },
      { slug: slug + "-player-points", sportsMarketType: "moneyline" },
      {
        slug: slug + "-quarter",
        groupTitle: "First Half",
        sportsMarketType: "moneyline",
      },
    ].map((extra) => ({ ...game, ...extra }));
    expect(groupMarkets([game, ...others])[0].markets).toEqual([game]);
    expect(marketLabel(game)).toBe("Победитель матча");
    expect(isRequestedMarket({ ...game, category: "Polymarket" })).toBe(true);
    expect(isRequestedMarket({ ...others[0], category: "Polymarket" })).toBe(
      false,
    );
    expect(
      isRequestedMarket({
        ...game,
        outcomes: game.outcomes.map((o, i) => ({
          ...o,
          name: i ? "No" : "Yes",
        })),
      }),
    ).toBe(false);
  });
});
