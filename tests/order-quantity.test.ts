import { describe, expect, it } from "vitest";
import { seed } from "./fixtures/workspace";
import type { Order } from "../src/domain/types";
import {
  normalizeBudgetBuy,
  assertOrderQuantities,
} from "../src/domain/order-quantity";
import { workspaceFromCloud } from "../src/domain/cloud";
import { migrate } from "../src/domain/persistence";
function order(): Order {
  return {
    ...seed().orders[0],
    source: "Polymarket",
    type: "Market",
    tif: "FOK",
    side: "Buy",
    quantity: 3.8947,
    filled: 3.946664,
    remaining: 0,
    status: "Filled",
    active: false,
    averagePrice: 0.75,
  };
}
describe("budget market BUY share accounting", () => {
  it("keeps actual matched shares and the original estimate separately", () => {
    const before = order();
    const result = normalizeBudgetBuy(before);
    expect(result).toMatchObject({
      quantity: 3.946664,
      originalQuantity: 3.8947,
      filled: 3.946664,
      remaining: 0,
      averagePrice: 0.75,
    });
    expect(before.quantity).toBe(3.8947);
    expect(() => assertOrderQuantities(result)).not.toThrow();
    expect(normalizeBudgetBuy(result)).toEqual(result);
  });
  it("does not normalize active, partial, sell, limit or unverified records", () => {
    for (const change of [
      { active: true },
      { status: "Partial" },
      { side: "Sell" },
      { type: "Limit" },
      { source: "client" },
      { remaining: 1 },
      { tif: "GTC" },
    ] as Partial<Order>[]) {
      const original = { ...order(), ...change };
      expect(normalizeBudgetBuy(original)).toBe(original);
      expect(() => assertOrderQuantities(original)).toThrow();
    }
  });
  it("recovers an older verified snapshot without changing holdings, cash or fills", () => {
    const state = seed();
    state.orders = [order()];
    const raw = {
      ...state,
      id: "workspace",
      revision: 1,
      preferences: { settings: state.settings },
    };
    const restored = workspaceFromCloud(raw).data;
    expect(restored.orders[0].quantity).toBe(3.946664);
    expect(restored.orders[0].originalQuantity).toBe(3.8947);
    expect(restored.orders[0].filled).toBe(state.orders[0].filled);
    expect(restored.wallets).toEqual(state.wallets);
    expect(restored.positions).toEqual(state.positions);
    expect(() => migrate(state)).toThrow();
    expect(() => migrate(restored)).not.toThrow();
  });
  it("keeps validation strict for malformed historical limit orders", () => {
    const state = seed();
    state.orders = [{ ...order(), type: "Limit" }];
    expect(() =>
      workspaceFromCloud({ ...state, id: "workspace", revision: 1 }),
    ).toThrow();
  });
});
