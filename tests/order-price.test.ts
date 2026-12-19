import { describe, expect, it } from "vitest";
import { marketPriceBound } from "../src/domain/order-price";

describe("venue market-order price protection", () => {
  it("fixes the reported 0.7599 cap without raising the buy price", () => {
    expect(marketPriceBound(0.7599, 0.01, "Buy")).toBe("0.75");
    expect(marketPriceBound(0.7599, 0.01, "Sell")).toBe("0.76");
    expect(marketPriceBound(0.759999999, 0.01, "Buy")).toBe("0.75");
    expect(marketPriceBound(0.750000001, 0.01, "Sell")).toBe("0.76");
  });
  it("supports every venue tick, exact prices and floating point slippage", () => {
    for (const tick of [0.1, 0.01, 0.005, 0.0025, 0.001, 0.0001]) {
      for (const price of [0.7599, 0.23 * 1.02, 0.3, 0.6]) {
        const buy = Number(marketPriceBound(price, tick, "Buy"));
        const sell = Number(marketPriceBound(price, tick, "Sell"));
        expect(buy).toBeLessThanOrEqual(price + 1e-12);
        expect(sell).toBeGreaterThanOrEqual(price - 1e-12);
        expect(Math.abs(buy / tick - Math.round(buy / tick))).toBeLessThan(
          1e-9,
        );
        expect(Math.abs(sell / tick - Math.round(sell / tick))).toBeLessThan(
          1e-9,
        );
      }
    }
    expect(marketPriceBound(0.7 * 1.1, 0.01, "Buy")).toBe("0.77");
    expect(marketPriceBound(0.3, 0.01, "Sell")).toBe("0.3");
  });
  it("rejects malformed protection and impossible inward rounding", () => {
    for (const price of [NaN, Infinity, -1, 0, 1])
      expect(() => marketPriceBound(price, 0.01, "Buy")).toThrow();
    expect(() => marketPriceBound(0.001, 0.01, "Buy")).toThrow();
    expect(() => marketPriceBound(0.999, 0.01, "Sell")).toThrow();
    expect(() => marketPriceBound(0.5, 0.003, "Buy")).toThrow();
  });
});
