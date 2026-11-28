import { describe, expect, it } from "vitest";
import {
  groupMarkets,
  marketLabel,
  marketSection,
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
  it("keeps matches separate and puts their markets into a deterministic numeric order", () => {
    const groups = groupMarkets([
      market("cs2-alpha-beta-game10"),
      market("other", { eventSlug: "other-match", eventTitle: "Other" }),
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
});
