import { expect, it } from "vitest";
import { activityContext } from "../src/domain/activity-context";
import { seed } from "./fixtures/workspace";
it("resolves explicit journal relationships without inventing a market from its description", () => {
  const s = seed();
  const order = s.orders[0];
  const event = {
    id: "event",
    type: "Order",
    time: "2026-01-01T00:00:00Z",
    status: "Open",
    description: s.markets[0].name,
    ref: order.id,
  };
  expect(activityContext(s, event)).toEqual({
    market: s.markets.find((m) => m.id === order.marketId)!.shortName,
    wallet: s.wallets.find((w) => w.id === order.walletId)!.name,
  });
  expect(activityContext(s, { ...event, ref: undefined })).toEqual({
    market: "Без рынка",
    wallet: "Кабинет",
  });
  expect(
    activityContext(s, { ...event, marketId: "missing", walletId: "missing" }),
  ).toEqual({ market: "Рынок недоступен", wallet: "Кошелёк недоступен" });
});
