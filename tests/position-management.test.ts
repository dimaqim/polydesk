import { expect, it } from "vitest";
import { seed } from "./fixtures/workspace";
import {
  positionGroup,
  sellableShares,
  sellQuote,
  tradablePosition,
} from "../src/domain/position-management";
import { workspaceDocument, workspaceFromCloud } from "../src/domain/cloud";
import { available } from "../src/domain/portfolio";
function state() {
  const s = seed();
  s.orders = [];
  s.positions = [
    {
      ...s.positions[0],
      marketId: s.markets[0].id,
      outcomeId: s.markets[0].outcomes[0].id,
      quantity: 12.3456,
      status: "Open",
    },
  ];
  return s;
}
it("keeps settled losing tokens out of active bets, while preserving the financial record", () => {
  const s = state(),
    p = s.positions[0];
  s.markets[0].status = "Closed";
  s.markets[0].outcomes[0].price = 0;
  expect(tradablePosition(s, p)).toBe(false);
  expect(positionGroup(s, p)).toBe("Closed");
  expect(p.quantity).toBe(12.3456);
  s.settings.hiddenPositions = [p.id];
  expect(positionGroup(s, p)).toBe("Closed");
  expect(s.positions).toContain(p);
});
it("excludes reserved sell shares and rounds a sale down instead of overselling", () => {
  const s = state(),
    p = s.positions[0];
  s.orders = [
    {
      ...seed().orders[0],
      walletId: p.walletId,
      marketId: p.marketId,
      outcomeId: p.outcomeId,
      side: "Sell",
      active: true,
      remaining: 2,
      status: "Open",
    },
  ];
  expect(sellableShares(s, p)).toBe(10.34);
  expect(sellQuote(s, p, 50).shares).toBe(5.17);
});
it("estimates proceeds from actual available bids within price protection, not the midpoint", () => {
  const s = state(),
    p = s.positions[0];
  s.settings.slippage = 2;
  s.markets[0].outcomes[0].bids = [
    { price: 0.8, quantity: 3 },
    { price: 0.79, quantity: 2 },
    { price: 0.5, quantity: 20 },
  ];
  expect(sellQuote(s, p)).toMatchObject({
    shares: 12.34,
    matched: 5,
    proceeds: expect.closeTo(3.98),
    unfilled: expect.closeTo(7.34),
  });
});
it("reads legacy preferences without hiding current holdings", () => {
  const s = state();
  s.settings.hiddenPositions = [s.positions[0].id];
  const doc = workspaceDocument(s);
  const restored = workspaceFromCloud({
    ...s,
    id: "workspace",
    revision: 1,
    preferences: doc.preferences,
  }).data;
  expect(restored.settings.hiddenPositions).toEqual(s.settings.hiddenPositions);
  expect(restored.positions).toEqual(s.positions);
  expect(positionGroup(restored, restored.positions[0])).toBe("Open");
});
it("keeps asynchronous live order/cash snapshots loadable, with spendable funds floored at zero", () => {
  const s = state();
  const w = s.wallets[0];
  w.cash = 1;
  s.orders = [
    {
      ...seed().orders[0],
      walletId: w.id,
      source: "Polymarket",
      quantity: 5,
      filled: 0,
      remaining: 5,
      price: 0.8,
      side: "Buy",
      active: true,
      status: "Open",
    },
  ];
  const restored = workspaceFromCloud({
    ...s,
    id: "workspace",
    revision: 1,
  }).data;
  expect(available(restored, w.id)).toBe(0);
  expect(restored.wallets[0].cash).toBe(1);
  expect(restored.orders[0].remaining).toBe(5);
});
it("keeps a temporarily paused market in active positions rather than calling it finished", () => {
  const s = state();
  s.markets[0].acceptingOrders = false;
  expect(positionGroup(s, s.positions[0])).toBe("Open");
  expect(tradablePosition(s, s.positions[0])).toBe(false);
});
it("never offers a sale from an archived account", () => {
  const s = state();
  s.wallets.find((w) => w.id === s.positions[0].walletId)!.archived = true;
  expect(tradablePosition(s, s.positions[0])).toBe(false);
  expect(sellableShares(s, s.positions[0])).toBe(0);
});
it("moves the result of a resolved holding out of the open-bet result without changing money", async () => {
  const { positionPerformance } =
    await import("../src/domain/position-management");
  const s = state(),
    p = s.positions[0];
  s.markets[0].status = "Closed";
  s.markets[0].outcomes[0].price = 0;
  const cash = s.wallets.map((w) => w.cash),
    realized = s.wallets
      .filter((w) => !w.archived)
      .reduce((n, w) => n + w.realized, 0);
  expect(positionPerformance(s)).toEqual({
    open: 0,
    completed: realized - p.quantity * p.averageEntry,
  });
  expect(s.wallets.map((w) => w.cash)).toEqual(cash);
});
