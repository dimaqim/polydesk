"use client";
import { useRef, useState } from "react";
import { VenueExecutions } from "./venue-executions";
import { TradeProgress } from "./trade-progress";
import { RefreshCw, X } from "lucide-react";
import { useWorkspace } from "@/domain/store";
import type { Market } from "@/domain/types";
import {
  positionGroup,
  sellQuote,
  sellableShares,
} from "@/domain/position-management";
import { getOutcome } from "@/domain/engine";
import {
  Button,
  cents,
  ErrorMessage,
  InfoTip,
  Modal,
  money,
  number,
  Status,
} from "./ui";
export function TradeActivity({ market }: { market: Market }) {
  const store = useWorkspace(),
    s = store.data;
  const [all, setAll] = useState(false);
  const [sale, setSale] = useState<string | null>(null);
  const [cancel, setCancel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  const positions = s.positions.filter(
    (p) =>
      positionGroup(s, p) === "Open" &&
      !s.wallets.find((w) => w.id === p.walletId)?.archived &&
      (all || p.marketId === market.id),
  );
  const orders = s.orders
    .filter(
      (o) =>
        (all || o.marketId === market.id) &&
        !s.wallets.find((w) => w.id === o.walletId)?.archived,
    )
    .slice()
    .sort(
      (a, b) =>
        Number(b.active) - Number(a.active) ||
        Date.parse(b.created) - Date.parse(a.created),
    )
    .slice(0, 30);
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
    <section className="trade-activity panel" aria-label="Управление сделками">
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
      <div
        className="trade-activity-scroll"
        tabIndex={0}
        role="region"
        aria-label="Доли и заявки по счетам"
      >
        <TradeProgress marketId={all ? undefined : market.id} />
        <h3 className="deals-section-heading">Купленные доли</h3>
        {positions.length ? (
          <table className="trade-deals-table">
            <thead>
              <tr>
                <th>Счёт / исход</th>
                <th>Доли</th>
                <th>Вход / сейчас</th>
                <th>Результат</th>
                <th>Продажа ≈</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => {
                const { outcome, market: m } = getOutcome(
                    s,
                    p.marketId,
                    p.outcomeId,
                  ),
                  q = sellQuote(s, p),
                  pnl = p.quantity * (outcome.price - p.averageEntry);
                return (
                  <tr key={p.id}>
                    <td>
                      <strong>
                        {s.wallets.find((w) => w.id === p.walletId)?.name}
                      </strong>
                      <span title={all ? m.name : outcome.name}>
                        {all ? m.shortName : outcome.name}
                      </span>
                    </td>
                    <td>
                      {number(p.quantity)}
                      <small>Доступно {number(sellableShares(s, p))}</small>
                    </td>
                    <td>
                      {cents(p.averageEntry)} / {cents(outcome.price)}
                    </td>
                    <td className={pnl >= 0 ? "positive" : "negative"}>
                      {pnl >= 0 ? "+" : "−"}
                      {money(Math.abs(pnl))}
                    </td>
                    <td>
                      {q.matched > 0 ? money(q.proceeds) : "Нет покупателей"}
                    </td>
                    <td>
                      <Button
                        disabled={busy || !q.shares || !q.matched}
                        onClick={() => {
                          setError("");
                          setSale(p.id);
                        }}
                      >
                        Продать
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="trade-deals-empty">
            {all ? "Нет активных позиций" : "В этом рынке нет активных позиций"}
          </p>
        )}
        <h3 className="deals-section-heading">Заявки и их статус</h3>
        {orders.length ? (
          <table className="trade-deals-table">
            <thead>
              <tr>
                <th>Счёт / исход</th>
                <th>Заявка</th>
                <th>Исполнено / всего</th>
                <th>Цена</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const { outcome } = getOutcome(s, o.marketId, o.outcomeId);
                const held =
                  o.side === "Buy" && o.filled > 0
                    ? s.positions.find(
                        (p) =>
                          p.walletId === o.walletId &&
                          p.marketId === o.marketId &&
                          p.outcomeId === o.outcomeId &&
                          positionGroup(s, p) === "Open",
                      )
                    : undefined;
                return (
                  <tr key={o.id}>
                    <td>
                      <strong>
                        {s.wallets.find((w) => w.id === o.walletId)?.name}
                      </strong>
                      <span>{outcome.name}</span>
                    </td>
                    <td>
                      <span
                        className={`order-direction ${o.side === "Buy" ? "buy" : "sell"}`}
                      >
                        {o.side === "Buy" ? "Покупка" : "Продажа"}
                      </span>
                      <small>
                        {o.type === "Limit" ? "Лимитная" : "Рыночная"}
                      </small>
                    </td>
                    <td>
                      {number(o.filled)} / {number(o.quantity)}
                      {o.active && (
                        <small>Осталось {number(o.remaining)}</small>
                      )}
                    </td>
                    <td>
                      {o.filled > 0 && o.averagePrice > 0
                        ? cents(o.averagePrice)
                        : o.type === "Limit"
                          ? cents(o.price)
                          : "Уточняется"}
                    </td>
                    <td>
                      <Status
                        status={
                          o.active && o.type === "Market"
                            ? "Исполняется"
                            : o.status
                        }
                      />
                    </td>
                    <td>
                      {held && (
                        <Button
                          disabled={busy || !sellableShares(s, held)}
                          onClick={() => {
                            setError("");
                            setSale(held.id);
                          }}
                        >
                          Продать
                        </Button>
                      )}
                      {o.active && (
                        <button
                          className="icon-button"
                          type="button"
                          disabled={busy}
                          aria-label={`Отменить заявку ${o.id}`}
                          onClick={() => {
                            setError("");
                            setCancel(o.id);
                          }}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="trade-deals-empty">В этом рынке пока нет заявок</p>
        )}
        <VenueExecutions
          eventSlug={all ? undefined : (market.eventSlug ?? market.slug)}
        />
      </div>
      <ErrorMessage>{!sale && !cancel ? error : ""}</ErrorMessage>
      <Modal
        open={!!sale}
        onClose={() => {
          if (!busy) setSale(null);
        }}
        title="Продать позицию"
        description="Продажа по доступным заявкам покупателей."
      >
        {position && quote && (
          <>
            <div className="detail-row">
              <span>Счёт</span>
              <strong>
                {s.wallets.find((w) => w.id === position.walletId)?.name}
              </strong>
            </div>
            <div className="detail-row">
              <span>Доли к продаже</span>
              <strong>{number(quote.shares)}</strong>
            </div>
            <div className="detail-row">
              <span>Ожидаемое поступление</span>
              <strong>≈ {money(quote.proceeds)}</strong>
              <InfoTip label="Расчёт продажи">
                Оценка до комиссии по текущему стакану. Перед отправкой
                проверяется свежая цена. Если ликвидности мало, исполнится
                доступная часть; остаток не продаётся.
              </InfoTip>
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
            disabled={busy || !quote?.matched}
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
