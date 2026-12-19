import type { Outcome, Side } from "./types";
/** Executable side of the book. A reference/midpoint is never a buy/sell quote. */
export function executionPrice(
  outcome: Pick<Outcome, "bids" | "asks">,
  side: Side,
): number | undefined {
  const levels = side === "Buy" ? outcome.asks : outcome.bids;
  const prices = levels
    .filter((l) => l.quantity > 0 && l.price > 0 && l.price < 1)
    .map((l) => l.price);
  return prices.length
    ? side === "Buy"
      ? Math.min(...prices)
      : Math.max(...prices)
    : undefined;
}
