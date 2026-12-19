import { expect, it } from "vitest";
import { executionPrice } from "../src/domain/quote-price";
it("uses the buy ask and sell bid instead of a cached probability or midpoint", () => {
  const o = {
    price: 0.58,
    bids: [{ price: 0.48, quantity: 10 }],
    asks: [
      { price: 0.55, quantity: 1 },
      { price: 0.53, quantity: 20 },
    ],
  };
  expect(executionPrice(o, "Buy")).toBe(0.53);
  expect(executionPrice(o, "Sell")).toBe(0.48);
});
it("does not pass off an indicative price or zero-size liquidity as an executable quote", () => {
  expect(executionPrice({ bids: [], asks: [] }, "Buy")).toBeUndefined();
  expect(
    executionPrice({ bids: [], asks: [{ price: 0.5, quantity: 0 }] }, "Buy"),
  ).toBeUndefined();
});
