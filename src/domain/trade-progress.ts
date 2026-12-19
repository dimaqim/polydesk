import type { OrderRequest, Side } from "./types";
export interface TradeProgressEntry {
  id: string;
  requestId: string;
  walletId: string;
  marketId: string;
  side: Side;
  message: string;
  orderId?: string;
  failed?: boolean;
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
export function beginTradeProgress(request: OrderRequest) {
  emit([
    ...snapshot.filter((e) => e.requestId !== request.id),
    ...request.allocations.map((a) => ({
      id: `${request.id}:${a.walletId}`,
      requestId: request.id,
      walletId: a.walletId,
      marketId: request.marketId,
      side: request.side,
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
export function failTradeProgress(requestId: string, message: string) {
  emit(
    snapshot.map((e) =>
      e.requestId === requestId && !e.orderId
        ? { ...e, message, failed: true }
        : e,
    ),
  );
}
export function dismissTradeProgress(id: string) {
  emit(snapshot.filter((e) => e.id !== id));
}
export function clearVerifiedTradeProgress(ids: string[]) {
  const set = new Set(ids);
  emit(snapshot.filter((e) => !e.orderId || !set.has(e.orderId)));
}
export function clearTradeProgress() {
  emit(empty);
}
