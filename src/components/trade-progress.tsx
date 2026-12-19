"use client";
import { useWorkspace } from "@/domain/store";
import {
  dismissTradeProgress,
  emptyTradeProgress,
  subscribeTradeProgress,
  tradeProgressSnapshot,
} from "@/domain/trade-progress";
import { LoaderCircle, X } from "lucide-react";
import { useSyncExternalStore } from "react";
export function TradeProgress({
  marketId,
  requestId,
}: {
  marketId?: string;
  requestId?: string;
}) {
  const entries = useSyncExternalStore(
    subscribeTradeProgress,
    tradeProgressSnapshot,
    emptyTradeProgress,
  );
  const wallets = useWorkspace((s) => s.data.wallets);
  const shown = entries.filter(
    (e) =>
      (!marketId || e.marketId === marketId) &&
      (!requestId || e.requestId === requestId),
  );
  if (!shown.length) return null;
  return (
    <div className="trade-progress-list" aria-live="polite">
      {shown.map((e) => (
        <div key={e.id} className="trade-progress-row" role="status">
          {!e.failed && (
            <LoaderCircle
              size={16}
              className="progress-spinner"
              aria-hidden="true"
            />
          )}
          <span
            className={`order-direction ${e.side === "Buy" ? "buy" : "sell"}`}
          >
            {e.side === "Buy" ? "Покупка" : "Продажа"}
          </span>
          <span>
            <strong>{wallets.find((w) => w.id === e.walletId)?.name}</strong>
            <small>{e.message}</small>
          </span>
          {e.failed && (
            <button
              type="button"
              aria-label="Скрыть сообщение об отправке"
              onClick={() => dismissTradeProgress(e.id)}
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
