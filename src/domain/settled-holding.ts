/** Zero-value remnants of resolved markets are not positions the user can sell.
 * Transfer their verified remaining cost into completed PnL when pruning the snapshot.
 * Historical fills and orders remain intact; this does not redeem or move tokens.
 */
export function settledHoldingAdjustment(
  position: {
    status: string;
    currentSize: string | number;
    currentPrice: string | number;
    avgPrice: string | number;
  },
  marketClosed: boolean,
): number | null {
  if (!marketClosed || position.status !== "REDEEMABLE") return null;
  const size = Number(position.currentSize),
    price = Number(position.currentPrice),
    average = Number(position.avgPrice);
  if (
    !Number.isFinite(size) ||
    !Number.isFinite(price) ||
    !Number.isFinite(average) ||
    size < 0 ||
    price < 0 ||
    price > 1 ||
    average < 0 ||
    average > 1
  )
    throw Error("Некорректные данные завершённой позиции Polymarket.");
  return price === 0 && size > 0 ? -size * average : null;
}
