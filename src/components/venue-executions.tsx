"use client";
import { useWorkspace } from "@/domain/store";
import type { VenueExecution } from "@/domain/venue-execution";
import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { DealLane, DealStat } from "./deal-card";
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
  if (!key)
    return (
      <DealLane
        title="Исполненные покупки и продажи"
        count={0}
        className="venue-executions"
      >
        <p className="deal-empty">Исполнений пока нет</p>
      </DealLane>
    );
  const current = state.workspaceId === workspaceId;
  const trades = current
    ? state.trades
        .filter((t) => !eventSlug || t.eventSlug === eventSlug)
        .slice(0, 50)
    : [];
  return (
    <DealLane
      title="Исполненные покупки и продажи"
      count={current && !state.loading ? trades.length : undefined}
      className="venue-executions"
    >
      {(!current || state.loading) && (
        <p className="deal-empty" role="status">
          <LoaderCircle size={14} className="progress-spinner" /> Загружаем
          историю…
        </p>
      )}
      {current && state.warning && (
        <p className="sync-warning deal-empty" role="status">
          {state.warning}
        </p>
      )}
      {trades.map((t) => (
        <article className="deal-card execution-card" key={t.id}>
          <div className="deal-card-top">
            <strong>{t.walletName}</strong>
            <span
              className={`order-direction ${t.side === "BUY" ? "buy" : "sell"}`}
            >
              {t.side === "BUY" ? "Покупка" : "Продажа"}
            </span>
          </div>
          <p className="deal-market" title={t.market}>
            {t.market} · {t.outcome}
          </p>
          <dl className="deal-stats deal-execution-stats">
            <DealStat label="Доли">{number(t.quantity)}</DealStat>
            <DealStat label="Цена">{cents(t.price)}</DealStat>
            <DealStat label="Сумма">{money(t.quantity * t.price)}</DealStat>
          </dl>
          <footer className="deal-card-footer">
            <span>Исполнено</span>
            <time dateTime={new Date(t.time).toISOString()}>
              {dateTime(t.time)}
            </time>
          </footer>
        </article>
      ))}
      {!trades.length && current && !state.loading && !state.warning && (
        <p className="deal-empty">Исполнений пока нет</p>
      )}
    </DealLane>
  );
}
