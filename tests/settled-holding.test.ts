import { expect, it } from "vitest";
import { settledHoldingAdjustment } from "../src/domain/settled-holding";
const residual = {
  status: "REDEEMABLE",
  currentSize: "36.36",
  currentPrice: "0",
  avgPrice: "0.0499",
};
it("prunes only verified worthless settled remnants while retaining the completed loss", () => {
  const delta = settledHoldingAdjustment(residual, true);
  expect(delta).toBeCloseTo(-1.814364, 8);
  expect(2 + 1.25 - 0.0864 + delta!).toBeCloseTo(1.349236, 8);
});
it("keeps valuable redemptions, open/unknown markets and historical closed positions", () => {
  expect(
    settledHoldingAdjustment({ ...residual, currentPrice: "1" }, true),
  ).toBeNull();
  expect(settledHoldingAdjustment(residual, false)).toBeNull();
  expect(
    settledHoldingAdjustment({ ...residual, status: "OPEN" }, true),
  ).toBeNull();
  expect(
    settledHoldingAdjustment({ ...residual, status: "CLOSED" }, true),
  ).toBeNull();
});
it("fails closed instead of deleting malformed settlement data", () => {
  expect(() =>
    settledHoldingAdjustment({ ...residual, avgPrice: "NaN" }, true),
  ).toThrow();
  expect(() =>
    settledHoldingAdjustment({ ...residual, currentSize: "-1" }, true),
  ).toThrow();
});
