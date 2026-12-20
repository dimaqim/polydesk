"use client";
import { activityContext } from "@/domain/activity-context";
import {
  getOutcome,
  portfolio,
  positionValue,
  walletStats,
} from "@/domain/portfolio";
import { activePosition } from "@/domain/position-management";
import { useWorkspace } from "@/domain/store";
import { orderCount, positionCount, ru } from "@/lib/locale";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Wallet,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CounterText } from "./counter-text";
import { useListHover } from "./use-list-hover";
import { FinancialValue } from "./financial-value";
import {
  cents,
  dateTime,
  MarketMark,
  money,
  number,
  Panel,
  PanelHead,
  signed,
  Status,
  Tabs,
  InfoTip,
  WalletMark,
} from "./ui";
const signedPercent = (value: number) =>
  `${value >= 0 ? "+" : "−"}${number(Math.abs(value), 2)}%`;
export function Overview() {
  const listHover = useListHover<HTMLDivElement>(
    "tbody > tr, .overview-orders > a, .ledger-activity > a",
  );
  const s = useWorkspace((x) => x.data),
    p = portfolio(s);
  const wallets = useMemo(
    () => s.wallets.filter((w) => !w.archived),
    [s.wallets],
  );
  const unknownBalances = wallets.some((w) => w.balanceKnown === false);
  const [ledger, setLedger] = useState("Positions");
  const reserved = wallets.reduce(
    (n, w) => n + walletStats(s, w.id).reserved,
    0,
  );
  const returnBase = p.equity - p.pnl;
  const returnPct =
    !unknownBalances && returnBase > 0 ? (p.pnl / returnBase) * 100 : undefined;
  return (
    <div className="precision-overview overview-compact">
      <div className="overview-sidebar">
        <section className="capital-portrait">
          <div className="capital-heading">
            <h2>{ru("Your portfolio")}</h2>
          </div>
          <div className="capital-total">
            <span>{ru("Total equity")}</span>
            <strong>
              {unknownBalances ? "—" : <FinancialValue value={p.equity} />}
            </strong>
            <div>
              <span className={p.pnl >= 0 ? "positive" : "negative"}>
                <CounterText>{ru(signed(p.pnl))}</CounterText>
              </span>
              <span>{ru("all-time profit")}</span>
            </div>
          </div>
          <div className="capital-stats">
            <div>
              <span>{ru("Available balance")}</span>
              <strong>
                {unknownBalances ? "—" : <FinancialValue value={p.available} />}
              </strong>
            </div>
            <div>
              <span>
                Доходность{" "}
                <InfoTip label="Период и база доходности">
                  За весь учтённый период, не за год. Результат делим на
                  расчётную базу: текущий капитал минус прибыль/убыток. Это не
                  доходность с учётом времени пополнений.
                </InfoTip>
              </span>
              <strong
                className={
                  returnPct === undefined
                    ? undefined
                    : returnPct >= 0
                      ? "positive"
                      : "negative"
                }
              >
                {returnPct === undefined ? (
                  "—"
                ) : (
                  <CounterText>{signedPercent(returnPct)}</CounterText>
                )}
              </strong>
              <small className="return-context">
                За всё учтённое время
                <br />
                База:{" "}
                {!unknownBalances && returnBase > 0
                  ? money(returnBase)
                  : "не определена"}
              </small>
            </div>
          </div>
          <div className="capital-composition">
            <div>
              <span>{ru("Capital at work")}</span>
              <strong>
                <CounterText>
                  {ru(
                    number(p.equity > 0 ? (p.exposure / p.equity) * 100 : 0, 1),
                  )}
                </CounterText>
                %
              </strong>
            </div>
            <div className="capital-split">
              <i
                style={{
                  width: `${p.equity > 0 ? (p.exposure / p.equity) * 100 : 0}%`,
                }}
              />
              <i
                style={{
                  width: `${p.equity > 0 ? (reserved / p.equity) * 100 : 0}%`,
                }}
              />
            </div>
            <div className="capital-legend">
              <span>
                <i />
                <CounterText>{ru(money(p.exposure, 0))}</CounterText>
                {ru(" exposed")}
              </span>
              <span>
                <CounterText>{ru(money(reserved, 0))}</CounterText>
                {ru(" reserved")}
              </span>
            </div>
          </div>
          <div className="capital-actions">
            <Link href="/funding">
              <ArrowDownLeft size={16} />
              {ru("Add funds")}
            </Link>
            <Link href="/wallets">
              <Wallet size={15} />
              <CounterText>{wallets.length}</CounterText>
              {ru(" wallets")}
            </Link>
          </div>
        </section>
      </div>
      <div className="overview-main">
        <Panel className="wallet-performance">
          <PanelHead
            title={ru("Wallet performance")}
            action={
              <Link
                className="button primary wallet-management-cta"
                href="/wallets"
              >
                {ru("Manage wallets")}
                <ChevronRight size={14} />
              </Link>
            }
          />
          <div className="table-wrap" ref={listHover}>
            <table className="snapshot-table">
              <thead>
                <tr>
                  <th>{ru("Wallet")}</th>
                  <th>{ru("Equity")}</th>
                  <th>{ru("Available")}</th>
                  <th>В работе</th>
                  <th>{ru("Total PnL")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {wallets.map((w) => {
                  const st = walletStats(s, w.id);
                  return (
                    <tr key={w.id}>
                      <td>
                        <Link href="/wallets" className="wallet-cell">
                          <WalletMark
                            name={w.name}
                            color={w.color}
                            identity={w.id}
                          />
                          <span>
                            {ru(w.name)}
                            <small>
                              {ru(w.tradingWalletAddress.slice(0, 6))}…
                              {ru(w.tradingWalletAddress.slice(-4))}
                            </small>
                          </span>
                        </Link>
                      </td>
                      <td>
                        {w.balanceKnown === false ? (
                          "—"
                        ) : (
                          <FinancialValue value={st.equity} />
                        )}
                      </td>
                      <td>
                        {w.balanceKnown === false ? (
                          "—"
                        ) : (
                          <FinancialValue value={st.available} />
                        )}
                      </td>
                      <td>
                        <div className="wallet-capital-bar">
                          <i
                            style={{
                              width: `${st.equity > 0 ? Math.min(100, Math.max(0, (st.exposure / st.equity) * 100)) : 0}%`,
                              background: w.color,
                            }}
                          />
                        </div>
                        <small>
                          <CounterText>
                            {positionCount(st.positions)}
                          </CounterText>{" "}
                          / <CounterText>{orderCount(st.orders)}</CounterText>
                        </small>
                      </td>
                      <td className={st.pnl >= 0 ? "positive" : "negative"}>
                        <CounterText>{ru(signed(st.pnl))}</CounterText>
                      </td>
                      <td>
                        <Link
                          href="/wallets"
                          className="table-arrow"
                          aria-label={`Открыть кошельки: ${ru(w.name)}`}
                          title="Открыть кошельки"
                        >
                          <span>Кошелёк</span>
                          <ArrowUpRight size={15} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel className="overview-ledger">
          <div className="ledger-header">
            <Tabs
              values={["Positions", "Orders", "Activity"]}
              value={ledger}
              onChange={setLedger}
              label={ru("Workspace ledger")}
            />
            <Link
              href={
                ledger === "Positions"
                  ? "/positions#holdings"
                  : ledger === "Orders"
                    ? "/positions#orders"
                    : "/positions#journal"
              }
              className="text-link"
            >
              {ru("View all")}
              <ChevronRight size={14} />
            </Link>
          </div>
          {ledger === "Positions" &&
            !s.positions.some((position) => activePosition(s, position)) && (
              <div className="overview-empty">
                <p>Нет открытых позиций</p>
                <Link className="button primary" href="/trade">
                  Перейти к рынкам
                </Link>
              </div>
            )}
          {ledger === "Orders" && !s.orders.length && (
            <p className="overview-empty">Заявок пока нет</p>
          )}
          {ledger === "Activity" && !s.activity.length && (
            <p className="overview-empty">Операций пока нет</p>
          )}
          {ledger === "Positions" ? (
            <div className="table-wrap" ref={listHover}>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>{ru("Market")}</th>
                    <th>{ru("Outcome / wallet")}</th>
                    <th>{ru("Value")}</th>
                    <th>{ru("PnL")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {s.positions
                    .filter((pos) => activePosition(s, pos))
                    .slice(0, 5)
                    .map((pos) => {
                      const { market, outcome } = getOutcome(
                        s,
                        pos.marketId,
                        pos.outcomeId,
                      );
                      const value = positionValue(s, pos);
                      const pnl = value - pos.quantity * pos.averageEntry;
                      return (
                        <tr key={pos.id}>
                          <td>
                            <Link
                              href="/positions#holdings"
                              className="market-cell"
                            >
                              <MarketMark
                                symbol={market.symbol}
                                image={market.icon}
                                color={market.color}
                              />
                              <span>
                                {ru(market.shortName)}
                                <small className="ledger-market-category">
                                  {ru(market.category)}
                                </small>
                                <small className="ledger-mobile-context">
                                  {ru(outcome.name)} /{ru(" ")}
                                  {ru(
                                    s.wallets.find((w) => w.id === pos.walletId)
                                      ?.name,
                                  )}
                                </small>
                              </span>
                            </Link>
                          </td>
                          <td>
                            {ru(outcome.name)}
                            <small>
                              {ru(
                                s.wallets.find((w) => w.id === pos.walletId)
                                  ?.name,
                              )}
                            </small>
                          </td>
                          <td>
                            <CounterText>{ru(money(value))}</CounterText>
                          </td>
                          <td className={pnl >= 0 ? "positive" : "negative"}>
                            <CounterText>{ru(signed(pnl))}</CounterText>
                          </td>
                          <td>
                            <Link
                              href="/positions#holdings"
                              aria-label={ru("View position")}
                            >
                              <ArrowUpRight size={14} />
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          ) : ledger === "Orders" ? (
            <div className="overview-orders" ref={listHover}>
              {s.orders.slice(0, 5).map((o) => (
                <Link href="/positions#orders" key={o.id}>
                  <div>
                    <strong>
                      {ru(
                        getOutcome(s, o.marketId, o.outcomeId).market.shortName,
                      )}
                    </strong>
                    <small>
                      {ru(o.side)}
                      {ru(" ")}
                      {ru(
                        getOutcome(s, o.marketId, o.outcomeId).outcome.name,
                      )}{" "}
                      /{ru(" ")}
                      {ru(s.wallets.find((w) => w.id === o.walletId)?.name)}
                    </small>
                  </div>
                  <span>
                    <CounterText>
                      {o.type === "Limit"
                        ? cents(o.price)
                        : o.averagePrice > 0
                          ? cents(o.averagePrice)
                          : "Уточняется"}
                    </CounterText>
                    <small className="inline-meta">
                      <span>{number(o.quantity)} долей</span>
                      <span>
                        {o.type === "Limit"
                          ? `≈ ${money(o.quantity * o.price)}`
                          : o.filled > 0
                            ? `Исполнено на ${money(o.filled * o.averagePrice)}`
                            : "Сумма уточняется"}
                      </span>
                    </small>
                    <time dateTime={o.created}>{dateTime(o.created)}</time>
                  </span>
                  <Status status={o.status} />
                  <ArrowUpRight size={14} />
                </Link>
              ))}
            </div>
          ) : (
            <div className="ledger-activity" ref={listHover}>
              {s.activity.slice(0, 5).map((a) => (
                <Link href="/positions#journal" key={a.id}>
                  <span className="activity-icon">
                    {a.type.includes("Deposit") ? (
                      <ArrowDownLeft size={16} />
                    ) : a.type.includes("Automation") ? (
                      <Zap size={16} />
                    ) : (
                      <Wallet size={16} />
                    )}
                  </span>
                  <div>
                    <strong>{ru(a.type)}</strong>
                    <small className="inline-meta">
                      <span>{activityContext(s, a).market}</span>
                      <span>{activityContext(s, a).wallet}</span>
                    </small>
                  </div>
                  <span>{ru(dateTime(a.time))}</span>
                </Link>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
