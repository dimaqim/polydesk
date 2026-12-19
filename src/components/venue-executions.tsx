"use client";
import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { useWorkspace } from "@/domain/store";
import type { VenueExecution } from "@/domain/venue-execution";
import { cents, dateTime, money, number } from "./ui";
export function VenueExecutions({ eventSlug }: { eventSlug?: string }) {
  const workspaceId = useWorkspace((s) => s.workspaceId);
  const key = useWorkspace((s) =>
    s.data.wallets
      .filter((w) => !w.archived)
      .map((w) => w.id)
      .join("|"),
  );
  const [state, setState] = useState<{
    workspaceId: string;
    trades: VenueExecution[];
    warning: string;
    loading: boolean;
  }>({ workspaceId: "", trades: [], warning: "", loading: true });
  useEffect(() => {
    if (!workspaceId || !key) return;
    let active = true,
      busy = false;
    const controller = new AbortController();
    async function read() {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const r = await fetch("/api/wallets/executions", {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await r.json();
        if (!r.ok) throw Error();
        if (active)
          setState((old) => ({
            workspaceId,
            trades: [
              ...new Map(
                [
                  ...(old.workspaceId === workspaceId
                    ? old.trades.filter((t) =>
                        body.unavailableWalletIds?.includes(t.walletId),
                      )
                    : []),
                  ...body.trades,
                ].map((t: VenueExecution) => [t.id, t]),
              ).values(),
            ].sort((a, b) => b.time - a.time),
            loading: false,
            warning: body.unavailable?.length
              ? `История временно недоступна: ${body.unavailable.join(", ")}`
              : "",
          }));
      } catch {
        if (active)
          setState((old) => ({
            ...old,
            trades: old.workspaceId === workspaceId ? old.trades : [],
            workspaceId,
            loading: false,
            warning:
              "История исполнений временно недоступна. Повторяем проверку.",
          }));
      } finally {
        busy = false;
      }
    }
    void read();
    const foreground = () => {
      if (document.visibilityState === "visible") void read();
    };
    document.addEventListener("visibilitychange", foreground);
    const timer = setInterval(() => void read(), 5000);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", foreground);
      controller.abort();
    };
  }, [workspaceId, key]);
  if (!key) return null;
  const current = state.workspaceId === workspaceId;
  const trades = current
    ? state.trades
        .filter((t) => !eventSlug || t.eventSlug === eventSlug)
        .slice(0, 50)
    : [];
  return (
    <section
      className="venue-executions"
      aria-label="Исполненные покупки и продажи"
    >
      <h3>Исполненные покупки и продажи</h3>
      {(!current || state.loading) && (
        <p role="status">
          <LoaderCircle size={14} className="progress-spinner" /> Загружаем
          историю Polymarket…
        </p>
      )}
      {current && state.warning && (
        <p className="sync-warning" role="status">
          {state.warning}
        </p>
      )}
      {trades.length ? (
        <div className="table-wrap">
          <table className="trade-deals-table">
            <thead>
              <tr>
                <th>Счёт / рынок</th>
                <th>Действие</th>
                <th>Доли</th>
                <th>Цена</th>
                <th>Сумма</th>
                <th>Исполнено</th>
              </tr>
            </thead>
            <tbody>
              {trades.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{t.walletName}</strong>
                    <span title={t.market}>
                      {t.market} · {t.outcome}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`order-direction ${t.side === "BUY" ? "buy" : "sell"}`}
                    >
                      {t.side === "BUY" ? "Покупка" : "Продажа"}
                    </span>
                  </td>
                  <td>{number(t.quantity)}</td>
                  <td>{cents(t.price)}</td>
                  <td>{money(t.quantity * t.price)}</td>
                  <td>{dateTime(t.time)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : current && !state.loading && !state.warning ? (
        <p className="trade-deals-empty">Исполнений пока нет</p>
      ) : null}
    </section>
  );
}
