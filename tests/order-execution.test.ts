import { describe, expect, it } from "vitest";
import {
  verifiedOrderAverage,
  type ExecutionOrder,
  type ExecutionTrade,
} from "../src/domain/order-execution";

const order = {
  id: "order",
  assetId: "asset",
  side: "BUY",
  sizeMatched: "36.36",
} satisfies ExecutionOrder;
const trade = (extra: Partial<ExecutionTrade> = {}): ExecutionTrade => ({
  id: "trade",
  takerOrderId: "order",
  assetId: "asset",
  side: "BUY",
  status: "CONFIRMED",
  price: "0.05",
  size: "36.36",
  makerOrders: [],
  updatedAt: "2026-11-29T23:52:10Z",
  ...extra,
});

describe("verified order execution prices", () => {
  it("reports price improvement independently of the submitted limit", () => {
    expect(verifiedOrderAverage(order, [trade()])).toBeCloseTo(0.05, 12);
  });
  it("recognizes the venue's TRADE_STATUS_CONFIRMED spelling without accepting pending matches", () => {
    expect(
      verifiedOrderAverage(order, [
        trade({ status: "TRADE_STATUS_CONFIRMED" }),
      ]),
    ).toBeCloseTo(0.05, 12);
    expect(
      verifiedOrderAverage(order, [trade({ status: "TRADE_STATUS_MATCHED" })]),
    ).toBe(0);
  });
  it("weights several executions by size and never counts another order", () => {
    const result = verifiedOrderAverage({ ...order, sizeMatched: "10" }, [
      trade({ id: "first", size: "4", price: "0.05" }),
      trade({ id: "second", size: "6", price: "0.08" }),
      trade({ id: "other", takerOrderId: "other", price: "0.99" }),
    ]);
    expect(result).toBeCloseTo(0.068, 12);
  });
  it("uses the exact maker leg price and size, not the taker or opposite outcome", () => {
    const maker = {
      orderId: "order",
      assetId: "asset",
      side: "BUY",
      price: "0.11",
      matchedAmount: "36.36",
    } satisfies ExecutionTrade["makerOrders"][number];
    expect(
      verifiedOrderAverage(order, [
        trade({
          takerOrderId: "different",
          assetId: "opposite",
          price: "0.89",
          makerOrders: [maker, { ...maker, orderId: "another", price: "0.3" }],
        }),
      ]),
    ).toBeCloseTo(0.11, 12);
  });
  it("keeps missing, incomplete and unsettled executions unknown", () => {
    for (const trades of [
      [],
      [trade({ size: "10" })],
      [trade({ status: "MATCHED" })],
      [trade({ status: "FAILED" })],
      [trade({ assetId: "opposite" })],
      [trade({ side: "SELL" })],
    ])
      expect(verifiedOrderAverage(order, trades)).toBe(0);
  });
  it("deduplicates trade updates and honors a later failure", () => {
    expect(verifiedOrderAverage(order, [trade(), trade()])).toBeCloseTo(
      0.05,
      12,
    );
    expect(
      verifiedOrderAverage(order, [
        trade(),
        trade({ status: "FAILED", updatedAt: "2026-11-29T23:53:00Z" }),
      ]),
    ).toBe(0);
  });
  it("rejects invalid execution values without fabricating an average", () => {
    for (const price of ["NaN", "Infinity", "0", "-0.1", "1.5"])
      expect(verifiedOrderAverage(order, [trade({ price })])).toBe(0);
    expect(
      verifiedOrderAverage({ ...order, sizeMatched: "0" }, [trade()]),
    ).toBe(0);
  });
});
