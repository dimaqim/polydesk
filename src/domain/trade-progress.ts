import type { OrderRequest, Side, State } from "./types";
export interface TradeProgressEntry {
  id: string;
  requestId: string;
  walletId: string;
  marketId: string;
  side: Side;
  outcomeId?: string;
  startingShares?: number;
  message: string;
  orderId?: string;
  failed?: boolean;
  uncertain?: boolean;
}
const empty: TradeProgressEntry[] = [];
let snapshot = empty;
const listeners = new Set<() => void>();
function emit(next: TradeProgressEntry[]) {
  snapshot = next;
  listeners.forEach((fn) => fn());
}
export const tradeProgressSnapshot = () => snapshot;
export const emptyTradeProgress = () => empty;
export const subscribeTradeProgress = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export function beginTradeProgress(
  request: OrderRequest,
  state?: Pick<State, "positions">,
) {
  emit([
    ...snapshot.filter((e) => e.requestId !== request.id),
    ...request.allocations.map((a) => ({
      id: `${request.id}:${a.walletId}`,
      requestId: request.id,
      walletId: a.walletId,
      marketId: request.marketId,
      side: request.side,
      outcomeId: request.outcomeId,
      startingShares:
        request.side === "Sell"
          ? state?.positions.find(
              (p) =>
                p.walletId === a.walletId &&
                p.marketId === request.marketId &&
                p.outcomeId === request.outcomeId &&
                p.status === "Open",
            )?.quantity
          : undefined,
      message: "Проверяем рынок и доступ",
    })),
  ]);
}
export function updateTradeProgress(
  requestId: string,
  walletId: string,
  message: string,
  orderId?: string,
) {
  emit(
    snapshot.map((e) =>
      e.requestId === requestId && e.walletId === walletId
        ? { ...e, message, orderId: orderId ?? e.orderId }
        : e,
    ),
  );
}
export function markUncertainTradeProgress(
  requestId: string,
  walletId: string,
  message: string,
) {
  emit(
    snapshot.map((entry) =>
      entry.requestId === requestId && entry.walletId === walletId
        ? { ...entry, message, uncertain: true, failed: false }
        : entry,
    ),
  );
}
export function failTradeProgress(
  requestId: string,
  message: string,
  walletId?: string,
) {
  emit(
    snapshot.map((e) =>
      e.requestId === requestId &&
      !e.orderId &&
      !e.uncertain &&
      (!walletId || e.walletId === walletId)
        ? { ...e, message, failed: true }
        : e,
    ),
  );
}
export function dismissTradeProgress(id: string) {
  emit(snapshot.filter((e) => e.id !== id));
}
export function clearVerifiedTradeProgress(
  ids: string[],
  state?: Pick<State, "orders" | "positions">,
) {
  const set = new Set(ids);
  emit(
    snapshot.flatMap((e) => {
      if (!e.orderId || !set.has(e.orderId)) return [e];
      const order = state?.orders.find((o) => o.id === e.orderId);
      if (
        e.side === "Sell" &&
        e.startingShares !== undefined &&
        order &&
        !order.active &&
        order.filled > 0
      ) {
        const current =
          state?.positions.find(
            (p) =>
              p.walletId === e.walletId &&
              p.marketId === e.marketId &&
              p.outcomeId === e.outcomeId &&
              p.status === "Open",
          )?.quantity ?? 0;
        // A fill receipt can precede the holdings index. Keep the action locked until
        // the server supplies the reduced balance; never invent the new financial state.
        if (current > Math.max(0, e.startingShares - order.filled) + 0.000001)
          return [
            { ...e, message: "Продажа исполнена — обновляем остаток долей" },
          ];
      }
      return [];
    }),
  );
}
export function clearTradeProgress() {
  emit(empty);
}
