"use client";
import { VenueExecutions } from "./venue-executions";
import { TradeProgress } from "./trade-progress";
import { useWorkspace } from "@/domain/store";
import { portfolio } from "@/domain/engine";
import { positionPerformance } from "@/domain/position-management";
import { OrdersPage, PositionsPage } from "./management";
import { AccountRefresh } from "./account-refresh";
import { SummaryCards, money, signed } from "./ui";
export function BetsPage() {
  const state = useWorkspace((s) => s.data),
    total = portfolio(state),
    performance = positionPerformance(state);
  return (
    <div className="bets-page">
      <SummaryCards
        items={[
          {
            label: "В купленных долях",
            value: money(total.exposure),
            visual: "positions",
          },
          {
            label: "Ожидают исполнения",
            value: state.orders.filter((o) => o.active).length,
            visual: "orders",
            detail: "Заявки, которые ещё не исполнились полностью.",
          },
          {
            label: "Исполненные заявки",
            value: state.orders.filter((o) => o.status === "Filled").length,
            visual: "complete",
          },
          {
            label: "Результат открытых ставок",
            value: signed(performance.open),
            visual: "trend",
            tone:
              performance.open < 0
                ? "negative"
                : performance.open > 0
                  ? "positive"
                  : undefined,
          },
        ]}
      />
      <TradeProgress />
      <AccountRefresh />
      <VenueExecutions />
      <section className="bets-section" aria-labelledby="bets-orders">
        <header className="bets-section-heading">
          <h2 id="bets-orders">Заявки</h2>
          <span>Статус и исполнение</span>
        </header>
        <OrdersPage embedded />
      </section>
      <section className="bets-section" aria-labelledby="bets-holdings">
        <header className="bets-section-heading">
          <h2 id="bets-holdings">Купленные доли</h2>
          <span>Стоимость и продажа</span>
        </header>
        <PositionsPage embedded />
      </section>
    </div>
  );
}
