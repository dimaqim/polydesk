"use client";
import { getOutcome } from "@/domain/portfolio";
import {
  positionGroup,
  sellableShares,
  sellQuote,
} from "@/domain/position-management";
import { useWorkspace } from "@/domain/store";
import {
  emptyTradeProgress,
  subscribeTradeProgress,
  tradeProgressSnapshot,
} from "@/domain/trade-progress";
import type { Market } from "@/domain/types";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { DealLane, DealStat } from "./deal-card";
import { TradeProgress } from "./trade-progress";
import {
  Button,
  cents,
  ErrorMessage,
  Modal,
  money,
  number,
  Status,
} from "./ui";
import { VenueExecutions } from "./venue-executions";
export function TradeActivity({
  market,
  standalone = false,
}: {
  market?: Market;
  standalone?: boolean;
}) {
  const store = useWorkspace(),
    s = store.data;
  const [all, setAll] = useState(standalone);
  const [sale, setSale] = useState<string | null>(null);
  const [cancel, setCancel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  const positions = s.positions.filter(
    (p) =>
      positionGroup(s, p) === "Open" &&
      !s.wallets.find((w) => w.id === p.walletId)?.archived &&
      (all || p.marketId === market?.id),
  );
  const orders = s.orders
    .filter(
      (o) =>
        o.active &&
        (all || o.marketId === market?.id) &&
        !s.wallets.find((w) => w.id === o.walletId)?.archived,
    )
    .slice()
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        Date.parse(b.created) - Date.parse(a.created),
    );
  const progress = useSyncExternalStore(
    subscribeTradeProgress,
    tradeProgressSnapshot,
    emptyTradeProgress,
  );
  const salePending = (walletId: string, marketId: string, outcomeId: string) =>
    progress.some(
      (e) =>
        !e.failed &&
        e.side === "Sell" &&
        e.walletId === walletId &&
        e.marketId === marketId &&
        e.outcomeId === outcomeId,
    );
  const position = s.positions.find((p) => p.id === sale);
  const quote = position ? sellQuote(s, position) : undefined;
  async function run(action: () => Promise<void>, done: () => void) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
      done();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className={`trade-activity ${standalone ? "deals-board" : "panel"}`}
      aria-label="Управление сделками"
    >
      {!standalone && (
        <header className="trade-activity-head">
          <h2>Мои сделки</h2>
          <button
            className="text-link"
            type="button"
            aria-pressed={all}
            onClick={() => setAll(!all)}
          >
            {all ? "Все рынки" : "Этот рынок"}
          </button>
          <Button
            disabled={busy}
            aria-label="Обновить сделки"
            onClick={() =>
              void run(
                () => store.refreshBalances(),
                () => {},
              )
            }
          >
            <RefreshCw size={14} />
          </Button>
        </header>
      )}
      <div
        className="trade-activity-scroll"
        tabIndex={0}
        role="region"
        aria-label="Доли и заявки по счетам"
      >
        <TradeProgress marketId={all ? undefined : market?.id} />
        <div className="deal-columns">
          <DealLane
            title="Заявки"
            count={orders.length}
            className="deal-orders"
          >
            {orders.length ? (
              orders.map((o) => {
                const { outcome, market: m } = getOutcome(
                  s,
                  o.marketId,
                  o.outcomeId,
                );
                return (
                  <article
                    className="deal-card"
                    key={o.id}
                    aria-label={`Заявка ${o.id}`}
                  >
                    <div className="deal-card-top">
                      <strong>
                        {s.wallets.find((w) => w.id === o.walletId)?.name}
                      </strong>
                      <Status
                        status={o.type === "Market" ? "Исполняется" : o.status}
                      />
                    </div>
                    <p className="deal-market" title={m.name}>
                      {m.shortName} · {outcome.name}
                    </p>
                    <div className="deal-order-kind">
                      <span
                        className={`order-direction ${o.side === "Buy" ? "buy" : "sell"}`}
                      >
                        {o.side === "Buy" ? "Покупка" : "Продажа"}
                      </span>
                      <span>
                        {o.type === "Limit" ? "Лимитная" : "Рыночная"}
                      </span>
                    </div>
                    <dl className="deal-stats">
                      <DealStat label="Исполнено / всего">
                        {number(o.filled)} / {number(o.quantity)}
                      </DealStat>
                      <DealStat label="Цена">
                        {o.filled > 0 && o.averagePrice > 0
                          ? cents(o.averagePrice)
                          : o.type === "Limit"
                            ? cents(o.price)
                            : "Уточняется"}
                      </DealStat>
                    </dl>
                    <footer className="deal-card-footer">
                      <span>Осталось {number(o.remaining)} долей</span>
                      <Button
                        disabled={busy}
                        aria-label={`Отменить заявку ${o.id}`}
                        onClick={() => {
                          setError("");
                          setCancel(o.id);
                        }}
                      >
                        Отменить
                      </Button>
                    </footer>
                  </article>
                );
              })
            ) : (
              <p className="deal-empty">Нет заявок в работе</p>
            )}
          </DealLane>
          <DealLane
            title="Купленные доли"
            count={positions.length}
            className="deal-holdings"
          >
            {positions.length ? (
              positions.map((p) => {
                const { outcome, market: m } = getOutcome(
                    s,
                    p.marketId,
                    p.outcomeId,
                  ),
                  q = sellQuote(s, p),
                  pnl = p.quantity * (outcome.price - p.averageEntry);
                return (
                  <article
                    className="deal-card"
                    key={p.id}
                    aria-label={`Доли ${s.wallets.find((w) => w.id === p.walletId)?.name}`}
                  >
                    <div className="deal-card-top">
                      <strong>
                        {s.wallets.find((w) => w.id === p.walletId)?.name}
                      </strong>
                      <span className="deal-quantity">
                        {number(p.quantity)} долей
                      </span>
                    </div>
                    <p className="deal-market" title={m.name}>
                      {m.shortName} · {outcome.name}
                    </p>
                    <dl className="deal-stats">
                      <DealStat label="Куплено по">
                        {cents(p.averageEntry)}
                      </DealStat>
                      <DealStat label="Сейчас">{cents(outcome.price)}</DealStat>
                      <DealStat
                        label="Результат"
                        tone={pnl >= 0 ? "positive" : "negative"}
                      >
                        {pnl >= 0 ? "+" : "−"}
                        {money(Math.abs(pnl))}
                      </DealStat>
                      <DealStat label="Продажа ≈">
                        {q.matched > 0 ? money(q.proceeds) : "Нет покупателей"}
                      </DealStat>
                    </dl>
                    <footer className="deal-card-footer">
                      {salePending(p.walletId, p.marketId, p.outcomeId) ? (
                        <span className="deal-pending" role="status">
                          <LoaderCircle
                            size={14}
                            className="progress-spinner"
                          />
                          Обновляем остаток долей…
                        </span>
                      ) : (
                        <>
                          <span>Доступно {number(sellableShares(s, p))}</span>
                          <Button
                            disabled={busy || !q.shares || !q.matched}
                            onClick={() => {
                              setError("");
                              setSale(p.id);
                            }}
                          >
                            Продать
                          </Button>
                        </>
                      )}
                    </footer>
                  </article>
                );
              })
            ) : (
              <p className="deal-empty">Нет купленных долей</p>
            )}
          </DealLane>
          <VenueExecutions
            eventSlug={all ? undefined : (market?.eventSlug ?? market?.slug)}
          />
        </div>
      </div>
      <ErrorMessage>{!sale && !cancel ? error : ""}</ErrorMessage>
      <Modal
        open={!!sale}
        onClose={() => {
          if (!busy) setSale(null);
        }}
        title="Продать позицию"
        description="Продажа доступных долей по текущей цене покупателей."
      >
        {position && quote && (
          <>
            <div className="sale-review">
              <div className="sale-identity">
                <strong>
                  {s.wallets.find((w) => w.id === position.walletId)?.name}
                </strong>
                <span>
                  {
                    getOutcome(s, position.marketId, position.outcomeId).market
                      .shortName
                  }{" "}
                  ·{" "}
                  {
                    getOutcome(s, position.marketId, position.outcomeId).outcome
                      .name
                  }
                </span>
              </div>
              <dl className="sale-facts">
                <DealStat label="Доли к продаже">
                  {number(quote.shares)}
                </DealStat>
                <DealStat label="Ожидаемое поступление">
                  ≈ {money(quote.proceeds)}
                </DealStat>
              </dl>
              <p className="sale-note">
                До комиссии. Итог зависит от цены в момент исполнения.
              </p>
            </div>
            {quote.unfilled > 0.000001 && (
              <p className="inline-warning">
                В стакане доступно {number(quote.matched)} из{" "}
                {number(quote.shares)} долей.
              </p>
            )}
          </>
        )}
        <ErrorMessage>{error}</ErrorMessage>
        <div className="dialog-actions">
          <Button disabled={busy} onClick={() => setSale(null)}>
            Назад
          </Button>
          <Button
            variant="danger"
            disabled={
              busy ||
              !quote?.matched ||
              (!!position &&
                salePending(
                  position.walletId,
                  position.marketId,
                  position.outcomeId,
                ))
            }
            onClick={() =>
              void run(
                () => store.close([sale!], 100, "Market", 0),
                () => setSale(null),
              )
            }
          >
            {busy ? "Отправляем…" : "Подтвердить продажу"}
          </Button>
        </div>
      </Modal>
      <Modal
        open={!!cancel}
        onClose={() => {
          if (!busy) setCancel(null);
        }}
        title="Отменить остаток заявки?"
        description="Уже купленные или проданные доли сохранятся."
      >
        <ErrorMessage>{error}</ErrorMessage>
        <div className="dialog-actions">
          <Button disabled={busy} onClick={() => setCancel(null)}>
            Назад
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() =>
              void run(
                () => store.cancel([cancel!]),
                () => setCancel(null),
              )
            }
          >
            {busy ? "Отменяем…" : "Отменить заявку"}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
