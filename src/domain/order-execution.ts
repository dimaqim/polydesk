export interface ExecutionOrder {
  id: string;
  assetId: string;
  side: string;
  sizeMatched: string;
}
export interface ExecutionTrade {
  id: string;
  updatedAt: string;
  status: string;
  takerOrderId: string;
  assetId: string;
  side: string;
  size: string;
  price: string;
  makerOrders: {
    orderId: string;
    assetId: string;
    side: string;
    matchedAmount: string;
    price: string;
  }[];
}

/** Zero means unavailable: a limit or a position's lifetime average is not an order fill price. */
export function verifiedOrderAverage(
  order: ExecutionOrder,
  trades: ExecutionTrade[],
): number {
  const matched = Number(order.sizeMatched);
  if (!Number.isFinite(matched) || matched <= 0) return 0;
  const latest = new Map<string, ExecutionTrade>();
  for (const trade of trades) {
    const previous = latest.get(trade.id);
    if (
      !previous ||
      Date.parse(trade.updatedAt) >= Date.parse(previous.updatedAt)
    )
      latest.set(trade.id, trade);
  }
  let quantity = 0;
  let cost = 0;
  for (const trade of latest.values()) {
    if (trade.status.replace(/^TRADE_STATUS_/, "") !== "CONFIRMED") continue;
    const parts =
      trade.takerOrderId === order.id
        ? [
            {
              assetId: trade.assetId,
              side: trade.side,
              size: trade.size,
              price: trade.price,
            },
          ]
        : trade.makerOrders
            .filter((maker) => maker.orderId === order.id)
            .map((maker) => ({ ...maker, size: maker.matchedAmount }));
    for (const part of parts) {
      if (part.assetId !== order.assetId || part.side !== order.side) continue;
      const size = Number(part.size);
      const price = Number(part.price);
      if (
        !Number.isFinite(size) ||
        size <= 0 ||
        !Number.isFinite(price) ||
        price <= 0 ||
        price > 1
      )
        return 0;
      quantity += size;
      cost += size * price;
    }
  }
  // Incomplete pagination, pending settlement or mismatched records must not look like a final average.
  return Math.abs(quantity - matched) <= 0.000001 ? cost / quantity : 0;
}
