import type { ActivityEvent, State } from "./types";
/** Resolve explicit links only. Descriptions and amounts are never used to guess a market. */
export function activityContext(state: State, event: ActivityEvent) {
  const related = event.ref
    ? (state.orders.find((o) => o.id === event.ref) ??
      state.positions.find((p) => p.id === event.ref))
    : undefined;
  const marketId = event.marketId ?? related?.marketId;
  const walletId = event.walletId ?? related?.walletId;
  return {
    market:
      state.markets.find((m) => m.id === marketId)?.shortName ??
      (marketId ? "Рынок недоступен" : "Без рынка"),
    wallet:
      state.wallets.find((w) => w.id === walletId)?.name ??
      (walletId ? "Кошелёк недоступен" : "Кабинет"),
  };
}

/** Old or awaiting-fill events may not have a recorded dollar amount. */
export function activityAmount(state: State, event: ActivityEvent) {
  if (event.amount !== undefined) return event.amount;
  if (event.type !== "Order" || !event.ref) return;
  const order = state.orders.find(
    (o) => o.id === event.ref && o.walletId === event.walletId,
  );
  if (!order || order.status !== event.status) return;
  if (order.filled > 0 && order.averagePrice > 0)
    return order.filled * order.averagePrice;
  if (order.type === "Limit" && order.quantity > 0 && order.price > 0)
    return order.quantity * order.price;
}
