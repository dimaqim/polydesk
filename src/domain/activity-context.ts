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
