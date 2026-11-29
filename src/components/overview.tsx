"use client";
import { CounterText } from "./counter-text";
import {
  getOutcome,
  portfolio,
  positionValue,
  walletStats,
} from "@/domain/engine";
import { useWorkspace } from "@/domain/store";
import { orderCount, positionCount, ru } from "@/lib/locale";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Wallet,
  Zap,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";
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
  WalletMark,
} from "./ui";
const Chart = dynamic(() => import("./chart"), {
  ssr: false,
  loading: () => <div className="chart-skeleton" />,
});
const CapitalLight = dynamic(() => import("./capital-light"), { ssr: false });
export function Metrics() {
  const s = useWorkspace((x) => x.data),
    p = portfolio(s);
  return (
    <div className="summary-strip">
      <div>
        <span>{ru("Total equity")}</span>
        <strong>
          <FinancialValue value={p.equity} />
        </strong>
      </div>
      <div>
        <span>{ru("Available balance")}</span>
        <strong>
          <FinancialValue value={p.available} />
        </strong>
      </div>
      <div>
        <span>{ru("Open exposure")}</span>
        <strong>
          <FinancialValue value={p.exposure} />
        </strong>
      </div>
      <div>
        <span>{ru("Total PnL")}</span>
        <strong className={p.pnl >= 0 ? "positive" : "negative"}>
          <FinancialValue value={p.pnl} signed />
        </strong>
      </div>
    </div>
  );
}
export function Overview() {
  const s = useWorkspace((x) => x.data),
    p = portfolio(s);
  const wallets = useMemo(
    () => s.wallets.filter((w) => !w.archived),
    [s.wallets],
  );
  const unknownBalances = wallets.some((w) => w.balanceKnown === false);
  const [chartTab, setChartTab] = useState("Equity");
  const [openedAt] = useState(() => Date.now());
  const [period, setPeriod] = useState("30D");
  const [ledger, setLedger] = useState("Positions");
  const days =
    period === "24H"
      ? 1
      : period === "7D"
        ? 7
        : period === "30D"
          ? 30
          : period === "90D"
            ? 90
            : 10000;
  const chartData = useMemo(() => {
    if (!wallets.length) return [];
    if (unknownBalances)
      return s.snapshots.map((point) => ({
        time: point.time,
        value: chartTab === "Equity" ? point.equity : point.pnl,
      }));
    const last = s.snapshots.at(-1) ?? {
      time: openedAt,
      equity: p.equity,
      pnl: p.pnl,
    };
    const end = Math.max(last.time, openedAt);
    const history = s.snapshots.filter((x) => x.time < end);
    const current = { time: end, equity: p.equity, pnl: p.pnl };
    const snapshots = [...history, current];
    const points = snapshots.filter((x) => x.time >= end - days * 864e5);
    const sampled =
      days >= 7
        ? [
            ...new Map(
              points.map((point) => [
                new Date(point.time).toISOString().slice(0, 10),
                point,
              ]),
            ).values(),
          ]
        : points;
    return (sampled.length < 2 ? snapshots.slice(-2) : sampled).map((x) => ({
      time: x.time,
      value: chartTab === "Equity" ? x.equity : x.pnl,
    }));
  }, [
    s.snapshots,
    days,
    chartTab,
    p.equity,
    p.pnl,
    openedAt,
    unknownBalances,
    wallets.length,
  ]);
  const change = (chartData.at(-1)?.value ?? 0) - (chartData[0]?.value ?? 0);
  const exposure = s.markets
    .map((m) => ({
      market: m,
      value: s.positions
        .filter((pos) => pos.marketId === m.id && pos.status === "Open")
        .reduce((n, pos) => n + positionValue(s, pos), 0),
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
  const reserved = wallets.reduce(
    (n, w) => n + walletStats(s, w.id).reserved,
    0,
  );
  const returnPct = p.equity !== p.pnl ? (p.pnl / (p.equity - p.pnl)) * 100 : 0;
  return (
    <div className="precision-overview">
      <section className="capital-portrait">
        <CapitalLight />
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
            <span>{ru("Total return")}</span>
            <strong className={returnPct >= 0 ? "positive" : "negative"}>
              {ru(returnPct >= 0 ? "+" : "")}
              <CounterText>{ru(number(returnPct, 2))}</CounterText>
              <small>%</small>
            </strong>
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
      <Panel className="performance-canvas">
        <PanelHead
          title={ru("Portfolio performance")}
          action={
            <Tabs
              values={["Equity", "PnL"]}
              value={chartTab}
              onChange={setChartTab}
              label={ru("Portfolio chart")}
              small
            />
          }
        />
        <div className="performance-context">
          <div>
            <strong>
              <FinancialValue
                value={
                  chartData.at(-1)?.value ??
                  (chartTab === "Equity" ? p.equity : p.pnl)
                }
              />
            </strong>
            <span className={change >= 0 ? "positive" : "negative"}>
              <CounterText>{ru(signed(change))}</CounterText>
              <small>{ru("this period")}</small>
            </span>
          </div>
          <Tabs
            values={["24H", "7D", "30D", "90D", "All"]}
            value={period}
            onChange={setPeriod}
            label={ru("Portfolio period")}
            small
          />
        </div>
        <Chart
          data={chartData}
          pnl={chartTab === "PnL"}
          height={278}
          viewKey={`${chartTab}:${period}`}
        />
      </Panel>
      <Panel className="wallet-performance">
        <PanelHead
          title={ru("Wallet performance")}
          subtitle={ru(`${wallets.length} wallets in your workspace`)}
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
        <div className="table-wrap">
          <table className="snapshot-table">
            <thead>
              <tr>
                <th>{ru("Wallet")}</th>
                <th>{ru("Equity")}</th>
                <th>{ru("Available")}</th>
                <th>{ru("Capital allocation")}</th>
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
                        <WalletMark name={w.name} color={w.color} />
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
                        <CounterText>{positionCount(st.positions)}</CounterText>{" "}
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
                        aria-label={`Открыть ${ru(w.name)}`}
                      >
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
      <Panel className="portfolio-allocation">
        <PanelHead
          title={ru("Open exposure")}
          action={
            <Link href="/positions" className="text-link">
              <CounterText>{p.positions}</CounterText>
              {ru(" positions")}
              <ChevronRight size={13} />
            </Link>
          }
        />
        <div className="allocation-total">
          <strong>
            <FinancialValue value={p.exposure} />
          </strong>
          <span>
            <CounterText>
              {ru(number(p.equity > 0 ? (p.exposure / p.equity) * 100 : 0, 1))}
            </CounterText>
            {ru("% of total equity")}
          </span>
        </div>
        <div className="allocation-bar">
          {exposure.map((x) => (
            <span
              key={x.market.id}
              title={ru(`${x.market.shortName}: ${money(x.value)}`)}
              style={{
                width: `${(x.value / p.exposure) * 100}%`,
                background: x.market.color,
              }}
            />
          ))}
        </div>
        <div className="allocation-ranking">
          {exposure.map((x) => (
            <Link href="/positions" key={x.market.id}>
              <i style={{ background: x.market.color }} />
              <span>{ru(x.market.shortName)}</span>
              <strong>
                <CounterText>{ru(money(x.value, 0))}</CounterText>
              </strong>
              <small>
                <CounterText>
                  {ru(number((x.value / p.exposure) * 100, 1))}
                </CounterText>
                %
              </small>
            </Link>
          ))}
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
                ? "/positions"
                : ledger === "Orders"
                  ? "/orders"
                  : "/activity"
            }
            className="text-link"
          >
            {ru("View all")}
            <ChevronRight size={14} />
          </Link>
        </div>
        {ledger === "Positions" ? (
          <div className="table-wrap">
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
                  .filter((pos) => pos.status === "Open")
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
                          <Link href="/positions" className="market-cell">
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
                            href="/positions"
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
          <div className="overview-orders">
            {s.orders.slice(0, 5).map((o) => (
              <Link href="/orders" key={o.id}>
                <div>
                  <strong>
                    {ru(
                      getOutcome(s, o.marketId, o.outcomeId).market.shortName,
                    )}
                  </strong>
                  <small>
                    {ru(o.side)}
                    {ru(" ")}
                    {ru(getOutcome(s, o.marketId, o.outcomeId).outcome.name)} /
                    {ru(" ")}
                    {ru(s.wallets.find((w) => w.id === o.walletId)?.name)}
                  </small>
                </div>
                <span>
                  <CounterText>{ru(cents(o.price))}</CounterText>
                </span>
                <Status status={o.status} />
                <ArrowUpRight size={14} />
              </Link>
            ))}
          </div>
        ) : (
          <div className="ledger-activity">
            {s.activity.slice(0, 5).map((a) => (
              <Link href="/activity" key={a.id}>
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
                  <small>{ru(a.description)}</small>
                </div>
                <span>{ru(dateTime(a.time))}</span>
              </Link>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
