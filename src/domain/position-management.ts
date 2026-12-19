import type { Position, State } from "./types";
export function activePosition(state: State, position: Position) {
  const market = state.markets.find((m) => m.id === position.marketId),
    wallet = state.wallets.find((w) => w.id === position.walletId);
  return (
    !!wallet &&
    !wallet.archived &&
    position.status === "Open" &&
    position.quantity > 0 &&
    market?.status !== "Closed"
  );
}
export function tradablePosition(state: State, position: Position) {
  const market = state.markets.find((m) => m.id === position.marketId),
    wallet = state.wallets.find((w) => w.id === position.walletId);
  return (
    activePosition(state, position) &&
    !!wallet?.enabled &&
    market?.status === "Open" &&
    market.acceptingOrders !== false
  );
}
export function positionGroup(state: State, position: Position) {
  if (state.settings.hiddenPositions?.includes(position.id)) return "Hidden";
  return activePosition(state, position) ? "Open" : "Closed";
}
export function sellableShares(state: State, position: Position) {
  if (!tradablePosition(state, position)) return 0;
  const reserved = state.orders
    .filter(
      (o) =>
        o.active &&
        o.side === "Sell" &&
        o.walletId === position.walletId &&
        o.marketId === position.marketId &&
        o.outcomeId === position.outcomeId,
    )
    .reduce((sum, o) => sum + o.remaining, 0);
  // Venue order share precision is two decimals; never round a sale up into reserved shares.
  return (
    Math.floor(Math.max(0, position.quantity - reserved) * 100 + 1e-8) / 100
  );
}
export function sellQuote(state: State, position: Position, percent = 100) {
  const shares =
    Math.floor(sellableShares(state, position) * percent + 1e-8) / 100;
  const bids =
    state.markets
      .find((m) => m.id === position.marketId)
      ?.outcomes.find((o) => o.id === position.outcomeId)?.bids ?? [];
  const levels = [...bids]
    .filter((l) => l.price > 0 && l.quantity > 0)
    .sort((a, b) => b.price - a.price);
  const minimum = Math.max(
    0.01,
    (levels[0]?.price ?? 0) * (1 - state.settings.slippage / 100),
  );
  let left = shares,
    proceeds = 0;
  for (const level of levels) {
    if (level.price < minimum) break;
    const fill = Math.min(left, level.quantity);
    proceeds += fill * level.price;
    left -= fill;
    if (left <= 1e-8) break;
  }
  return {
    shares,
    matched: shares - left,
    proceeds,
    unfilled: Math.max(0, left),
  };
}

/** Completed markets have a final outcome even when worthless tokens remain unredeemed. */
export function positionPerformance(state: State) {
  const wallets = state.wallets.filter((w) => !w.archived),
    ids = new Set(wallets.map((w) => w.id));
  let open = 0,
    settled = 0;
  for (const p of state.positions) {
    if (p.status !== "Open" || !ids.has(p.walletId)) continue;
    const m = state.markets.find((m) => m.id === p.marketId),
      o = m?.outcomes.find((o) => o.id === p.outcomeId);
    if (!o) continue;
    const change = p.quantity * (o.price - p.averageEntry);
    if (m?.status === "Closed") settled += change;
    else open += change;
  }
  return {
    open,
    completed: wallets.reduce((sum, w) => sum + w.realized, 0) + settled,
  };
}
