import { parseMarketUrl } from "./market-url";
import { activePosition } from "./position-management";
import type { ActivityEvent, Position, State } from "./types";
import { round, uid } from "./utils";
export const now = () => new Date().toISOString();
export function getOutcome(s: State, marketId: string, outcomeId: string) {
  const m = s.markets.find((m) => m.id === marketId);
  const o = m?.outcomes.find((o) => o.id === outcomeId);
  if (!m || !o)
    throw Error("Рынок или исход не найден. Обновите данные Polymarket.");
  return { market: m, outcome: o };
}
export function reserved(s: State, walletId: string) {
  return round(
    s.orders
      .filter((o) => o.walletId === walletId && o.active && o.side === "Buy")
      .reduce((a, o) => a + o.remaining * o.price * (1 + o.feeBps / 10000), 0),
  );
}
export function available(s: State, walletId: string) {
  return round(
    Math.max(
      0,
      (s.wallets.find((w) => w.id === walletId)?.cash ?? 0) -
        reserved(s, walletId),
    ),
  );
}
export function positionValue(s: State, p: Position) {
  return round(
    p.quantity * getOutcome(s, p.marketId, p.outcomeId).outcome.price,
  );
}
export function walletStats(s: State, id: string) {
  const positions = s.positions.filter(
    (p) => p.walletId === id && p.status === "Open",
  );
  const exposure = round(
    positions.reduce((a, p) => a + positionValue(s, p), 0),
  );
  const unrealized = round(
    positions.reduce(
      (a, p) => a + positionValue(s, p) - p.quantity * p.averageEntry,
      0,
    ),
  );
  const w = s.wallets.find((w) => w.id === id)!;
  return {
    exposure,
    unrealized,
    pnl: round(unrealized + w.realized),
    equity: round(w.cash + exposure),
    available: available(s, id),
    reserved: reserved(s, id),
    positions: positions.filter((p) => activePosition(s, p)).length,
    orders: s.orders.filter((o) => o.walletId === id && o.active).length,
  };
}
export function portfolio(s: State) {
  const wallets = s.wallets.filter((w) => !w.archived);
  const stats = wallets.map((w) => walletStats(s, w.id));
  return {
    equity: round(stats.reduce((a, w) => a + w.equity, 0)),
    available: round(stats.reduce((a, w) => a + w.available, 0)),
    exposure: round(stats.reduce((a, w) => a + w.exposure, 0)),
    pnl: round(stats.reduce((a, w) => a + w.pnl, 0)),
    realized: round(wallets.reduce((a, w) => a + w.realized, 0)),
    positions: s.positions.filter((p) => activePosition(s, p)).length,
    orders: s.orders.filter((o) => o.active).length,
  };
}
export function log(s: State, event: Omit<ActivityEvent, "id" | "time">) {
  s.activity.unshift({ ...event, id: uid(), time: now() });
}
export function findMarket(url: string, s: State) {
  const { eventSlug, marketSlug } = parseMarketUrl(url);
  const slug = marketSlug ?? eventSlug;
  const m = s.markets.find((m) => m.slug === slug);
  if (!m) throw Error("Откройте рынок по ссылке Polymarket.");
  return m;
}
