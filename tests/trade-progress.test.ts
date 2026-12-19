import { afterEach, expect, it } from "vitest";
import {
  beginTradeProgress,
  updateTradeProgress,
  tradeProgressSnapshot,
  clearVerifiedTradeProgress,
  failTradeProgress,
  clearTradeProgress,
} from "../src/domain/trade-progress";
import type { OrderRequest } from "../src/domain/types";
const request = {
  id: "request",
  marketId: "market",
  side: "Buy",
  allocations: [{ walletId: "one", amount: 3 }],
} as OrderRequest;
afterEach(clearTradeProgress);
it("retains an accepted operation across a delayed read, and clears it only when its verified ID is applied", () => {
  beginTradeProgress(request);
  updateTradeProgress("request", "one", "Принято", "venue-id");
  failTradeProgress("request", "Сеть недоступна");
  expect(tradeProgressSnapshot()[0]).toMatchObject({
    orderId: "venue-id",
  });
  expect(tradeProgressSnapshot()[0].failed).not.toBe(true);
  clearVerifiedTradeProgress(["other-id"]);
  expect(tradeProgressSnapshot()).toHaveLength(1);
  clearVerifiedTradeProgress(["venue-id"]);
  expect(tradeProgressSnapshot()).toEqual([]);
});
it("a preflight rejection is visibly failed rather than a fictitious accepted order", () => {
  beginTradeProgress(request);
  failTradeProgress("request", "Рынок закрыт");
  expect(tradeProgressSnapshot()[0]).toMatchObject({
    failed: true,
    message: "Рынок закрыт",
  });
  expect(tradeProgressSnapshot()[0].orderId).toBeUndefined();
});
it("blocks a second submission on the same account while an accepted request awaits a verified client snapshot", async () => {
  const { useWorkspace } = await import("../src/domain/store");
  beginTradeProgress(request);
  updateTradeProgress("request", "one", "Принято", "venue-id");
  await expect(
    useWorkspace.getState().execute({ ...request, id: "second-request" }),
  ).rejects.toThrow("Предыдущая заявка ещё проверяется");
  expect(tradeProgressSnapshot()).toHaveLength(1);
});
it("keeps a filled sale locked while the upstream holdings index still reports the old quantity", async () => {
  const { seed } = await import("./fixtures/workspace");
  const state = seed(),
    position = state.positions[0];
  position.quantity = 10;
  const sale = {
    ...request,
    side: "Sell" as const,
    marketId: position.marketId,
    outcomeId: position.outcomeId,
    allocations: [{ walletId: position.walletId, amount: 4 }],
  };
  beginTradeProgress(sale, state);
  updateTradeProgress(sale.id, position.walletId, "Принято", "sale");
  state.orders = [
    {
      ...state.orders[0],
      id: "sale",
      active: false,
      filled: 4,
      side: "Sell",
      status: "Filled",
    },
  ];
  clearVerifiedTradeProgress(["sale"], state);
  expect(tradeProgressSnapshot()[0].message).toContain("обновляем остаток");
  expect(position.quantity).toBe(10);
  position.quantity = 6;
  clearVerifiedTradeProgress(["sale"], state);
  expect(tradeProgressSnapshot()).toEqual([]);
});
it("releases an accepted unfilled limit sale once its verified open order reserves the shares", async () => {
  const { seed } = await import("./fixtures/workspace");
  const state = seed(),
    p = state.positions[0];
  const sale = {
    ...request,
    side: "Sell" as const,
    marketId: p.marketId,
    outcomeId: p.outcomeId,
    allocations: [{ walletId: p.walletId, amount: 4 }],
  };
  beginTradeProgress(sale, state);
  updateTradeProgress(sale.id, p.walletId, "Принято", "sale");
  state.orders = [
    {
      ...state.orders[0],
      id: "sale",
      active: true,
      filled: 0,
      side: "Sell",
      status: "Open",
    },
  ];
  clearVerifiedTradeProgress(["sale"], state);
  expect(tradeProgressSnapshot()).toEqual([]);
});
