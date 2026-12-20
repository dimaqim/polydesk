"use client";
import {
  executionMatchTitle,
  executionSport,
  executionSports,
} from "@/domain/execution-sport";
import Image from "next/image";
import { getOutcome } from "@/domain/portfolio";
import { sellableShares, sellQuote } from "@/domain/position-management";
import type { Order, Position, State } from "@/domain/types";
import type { VenueExecution } from "@/domain/venue-execution";
import { LoaderCircle, PackageOpen } from "lucide-react";
import { Button, cents, dateTime, money, number, signed, Status } from "./ui";

function NoDeals({ title }: { title: string }) {
  return (
    <div className="deals-empty" role="status">
      <PackageOpen size={32} strokeWidth={1.5} aria-hidden="true" />
      <p>{title}</p>
    </div>
  );
}
function Identity({
  state,
  walletId,
  marketId,
  outcomeId,
}: {
  state: State;
  walletId: string;
  marketId: string;
  outcomeId: string;
}) {
  const { market, outcome } = getOutcome(state, marketId, outcomeId);
  return (
    <>
      <strong>{market.shortName}</strong>
      <small className="inline-meta">
        <span>{outcome.name}</span>
        <span>
          {state.wallets.find((w) => w.id === walletId)?.name ??
            "Кошелёк недоступен"}
        </span>
      </small>
    </>
  );
}
function Direction({ buy, type }: { buy: boolean; type?: string }) {
  return (
    <>
      <span className={`order-direction ${buy ? "buy" : "sell"}`}>
        {buy ? "Покупка" : "Продажа"}
      </span>
      {type && <small>{type === "Limit" ? "Лимитная" : "Рыночная"}</small>}
    </>
  );
}
export function OrdersTable({
  state,
  orders,
  busy,
  onCancel,
}: {
  state: State;
  orders: Order[];
  busy: boolean;
  onCancel: (id: string) => void;
}) {
  if (!orders.length) return <NoDeals title="Нет заявок в работе" />;
  return (
    <table className="deals-table orders-table">
      <caption className="sr-only">Заявки в работе</caption>
      <thead>
        <tr>
          <th>Рынок / кошелёк</th>
          <th>Заявка</th>
          <th className="numeric">Цена / сумма ≈</th>
          <th className="numeric">
            Доли<small>Исполнено / всего</small>
          </th>
          <th>Создано</th>
          <th>Статус</th>
          <th>
            <span className="sr-only">Действия</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {orders.map((o) => {
          const price =
            o.filled > 0 && o.averagePrice > 0
              ? o.averagePrice
              : o.type === "Limit"
                ? o.price
                : undefined;
          const amount = o.filled * o.averagePrice + o.remaining * o.price;
          return (
            <tr key={o.id} aria-label={`Заявка ${o.id}`}>
              <td className="deal-identity">
                <Identity
                  state={state}
                  walletId={o.walletId}
                  marketId={o.marketId}
                  outcomeId={o.outcomeId}
                />
              </td>
              <td>
                <Direction buy={o.side === "Buy"} type={o.type} />
              </td>
              <td className="numeric">
                {price !== undefined ? cents(price) : "Уточняется"}
                <small>
                  {o.type === "Limit" || o.remaining === 0
                    ? money(amount)
                    : "Уточняется"}
                </small>
              </td>
              <td className="numeric">
                {number(o.filled)} / {number(o.quantity)}
                <small>Осталось {number(o.remaining)}</small>
              </td>
              <td>
                <time dateTime={o.created}>{dateTime(o.created)}</time>
              </td>
              <td>
                <Status
                  status={o.type === "Market" ? "Исполняется" : o.status}
                />
              </td>
              <td className="deal-actions">
                <Button
                  disabled={busy}
                  aria-label={`Отменить заявку ${o.id}`}
                  onClick={() => onCancel(o.id)}
                >
                  Отменить
                </Button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
export function HoldingsTable({
  state,
  positions,
  busy,
  pending,
  onSell,
}: {
  state: State;
  positions: Position[];
  busy: boolean;
  pending: (walletId: string, marketId: string, outcomeId: string) => boolean;
  onSell: (id: string) => void;
}) {
  if (!positions.length) return <NoDeals title="Нет купленных долей" />;
  return (
    <table className="deals-table holdings-table">
      <caption className="sr-only">Купленные доли</caption>
      <thead>
        <tr>
          <th>Рынок / кошелёк</th>
          <th className="numeric">Доли</th>
          <th className="numeric">Вход / сейчас</th>
          <th className="numeric">Результат</th>
          <th className="numeric">Продажа ≈</th>
          <th>
            <span className="sr-only">Действия</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {positions.map((p) => {
          const { outcome } = getOutcome(state, p.marketId, p.outcomeId),
            q = sellQuote(state, p),
            pnl = p.quantity * (outcome.price - p.averageEntry);
          return (
            <tr
              key={p.id}
              aria-label={`Доли ${state.wallets.find((w) => w.id === p.walletId)?.name}`}
            >
              <td className="deal-identity">
                <Identity
                  state={state}
                  walletId={p.walletId}
                  marketId={p.marketId}
                  outcomeId={p.outcomeId}
                />
              </td>
              <td className="numeric">
                {number(p.quantity)}
                <small>Доступно {number(sellableShares(state, p))}</small>
              </td>
              <td className="numeric">
                {cents(p.averageEntry)} / {cents(outcome.price)}
              </td>
              <td className={`numeric ${pnl >= 0 ? "positive" : "negative"}`}>
                {signed(pnl)}
              </td>
              <td className="numeric">
                {q.matched > 0 ? money(q.proceeds) : "Нет покупателей"}
              </td>
              <td className="deal-actions">
                {pending(p.walletId, p.marketId, p.outcomeId) ? (
                  <span className="deal-pending" role="status">
                    <LoaderCircle size={16} className="progress-spinner" />
                    Обновляем остаток долей…
                  </span>
                ) : (
                  <Button
                    disabled={busy || !q.shares || !q.matched}
                    onClick={() => onSell(p.id)}
                  >
                    Продать
                  </Button>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
export function ExecutionsTable({
  trades,
  loading,
  warning,
}: {
  trades: VenueExecution[];
  loading: boolean;
  warning: string;
}) {
  return (
    <>
      {loading && (
        <p className="deals-message" role="status">
          <LoaderCircle size={16} className="progress-spinner" />
          Загружаем историю…
        </p>
      )}
      {warning && (
        <p className="sync-warning deals-message" role="status">
          {warning}
        </p>
      )}
      {trades.length ? (
        <table className="deals-table executions-table">
          <caption className="sr-only">Исполненные покупки и продажи</caption>
          <thead>
            <tr>
              <th>Рынок / кошелёк</th>
              <th>Действие</th>
              <th className="numeric">Доли</th>
              <th className="numeric">Цена</th>
              <th className="numeric">Сумма</th>
              <th>Исполнено</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((t) => {
              const sport =
                executionSports[executionSport(t.eventSlug, t.market)];
              return (
                <tr key={t.id}>
                  <td className="deal-identity">
                    <div className="execution-identity">
                      {sport.icon && (
                        <Image
                          src={sport.icon}
                          width={28}
                          height={28}
                          alt={sport.label}
                          title={sport.label}
                        />
                      )}
                      <div>
                        <strong title={t.market}>
                          {sport.icon
                            ? executionMatchTitle(t.market)
                            : t.market}
                        </strong>
                        <small className="inline-meta">
                          <span>
                            {t.side === "BUY" ? "Куплено" : "Продано"}:{" "}
                            {t.outcome}
                          </span>
                          <span>{t.walletName}</span>
                        </small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <Direction buy={t.side === "BUY"} />
                  </td>
                  <td className="numeric">{number(t.quantity)}</td>
                  <td className="numeric">{cents(t.price)}</td>
                  <td className="numeric">{money(t.quantity * t.price)}</td>
                  <td>
                    <time dateTime={new Date(t.time).toISOString()}>
                      {dateTime(t.time)}
                    </time>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        !loading && <NoDeals title="Исполнений пока нет" />
      )}
    </>
  );
}
