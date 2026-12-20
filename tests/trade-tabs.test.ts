import { expect, it } from "vitest";
import { appendMatchTab, matchTabs } from "../src/domain/trade-tabs";
import { newestDraft } from "../src/domain/trade-draft";
import { seed } from "./fixtures/workspace";
it("keeps ten unique event tabs, groups maps and restores their order from account preferences", () => {
  const base = seed().markets[0];
  const markets = Array.from({ length: 11 }, (_, i) => ({
    ...base,
    id: `m${i}`,
    slug: `cs2-tab-${i}`,
    eventSlug: `cs2-tab-${i}`,
    category: "Киберспорт",
    sportsMarketType: "moneyline",
    teams: [{ name: `A${i}` }, { name: `B${i}` }],
  }));
  const keys = markets.slice(0, 10).map((m) => m.eventSlug);
  expect(appendMatchTab(keys, markets[0])).toEqual(keys);
  expect(() => appendMatchTab(keys, markets[10])).toThrow("10 матчей");
  const draft = newestDraft({
    updatedAt: 1,
    eventTabs: keys.slice().reverse(),
    tabMarketIds: { [keys[0]]: markets[0].id },
  })!;
  expect(
    matchTabs(
      [
        ...markets,
        {
          ...markets[0],
          id: "map",
          slug: `${keys[0]}-map-1`,
          sportsMarketType: "map_winner",
        },
      ],
      draft.eventTabs,
    ),
  ).toHaveLength(10);
  expect(matchTabs(markets, draft.eventTabs)[0]).toMatchObject({
    key: keys[9],
    sport: "CS2",
    title: "A9 — B9",
  });
  expect(matchTabs(markets, [])).toEqual([]);
  expect(
    newestDraft({ ...draft, eventTabs: [...keys, "extra"] }),
  ).toBeUndefined();
});
