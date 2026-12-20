"use client";
import * as Tabs from "@radix-ui/react-tabs";
import { getOutcome } from "@/domain/portfolio";
import { positionGroup, sellQuote } from "@/domain/position-management";
import { useWorkspace } from "@/domain/store";
import {
  emptyTradeProgress,
  subscribeTradeProgress,
  tradeProgressSnapshot,
} from "@/domain/trade-progress";
import type { Market } from "@/domain/types";
import { RefreshCw } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { ActivityLog } from "./activity";
import { DealStat } from "./deal-stat";
import { OrdersTable, HoldingsTable, ExecutionsTable } from "./deal-tables";
import { useVenueExecutions } from "./use-venue-executions";
import { useListHover } from "./use-list-hover";
import { useDealTab } from "./use-deal-tab";
import { TradeProgress } from "./trade-progress";
import { Button, ErrorMessage, Modal, money, number } from "./ui";
export function TradeActivity({
  market,
  standalone = false,
}: {
  market?: Market;
  standalone?: boolean;
}) {
  const listHover = useListHover<HTMLDivElement>("tbody > tr");
  const store = useWorkspace(),
    s = store.data;
  const [all, setAll] = useState(standalone);
  const [tab, setTab] = useDealTab(standalone);
  const executions = useVenueExecutions(
    all ? undefined : (market?.eventSlug ?? market?.slug),
  );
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
      <TradeProgress marketId={all ? undefined : market?.id} />
      <Tabs.Root value={tab} onValueChange={setTab} className="deal-workspace">
        <Tabs.List className="deal-tabs" aria-label="Разделы моих сделок">
          <Tabs.Trigger value="orders">
            Заявки <span>{orders.length}</span>
          </Tabs.Trigger>
          <Tabs.Trigger value="holdings">
            Купленные доли <span>{positions.length}</span>
          </Tabs.Trigger>
          <Tabs.Trigger value="executions">
            Исполненные покупки и продажи{" "}
            <span>{executions.loading ? "…" : executions.trades.length}</span>
          </Tabs.Trigger>
          {standalone && (
            <Tabs.Trigger value="journal">
              Журнал <span>{s.activity.length}</span>
            </Tabs.Trigger>
          )}
        </Tabs.List>
        {tab !== "journal" && (
          <p className="table-scroll-hint">
            Прокрутите таблицу вправо, чтобы увидеть все столбцы
          </p>
        )}
        <Tabs.Content
          value="orders"
          className="deal-table-scroll"
          ref={listHover}
          tabIndex={0}
        >
          <OrdersTable
            state={s}
            orders={orders}
            busy={busy}
            onCancel={(id) => {
              setError("");
              setCancel(id);
            }}
          />
        </Tabs.Content>
        <Tabs.Content
          value="holdings"
          className="deal-table-scroll"
          ref={listHover}
          tabIndex={0}
        >
          <HoldingsTable
            state={s}
            positions={positions}
            busy={busy}
            pending={salePending}
            onSell={(id) => {
              setError("");
              setSale(id);
            }}
          />
        </Tabs.Content>
        <Tabs.Content
          value="executions"
          className="deal-table-scroll"
          ref={listHover}
          tabIndex={0}
        >
          <ExecutionsTable {...executions} />
        </Tabs.Content>
        {standalone && (
          <Tabs.Content value="journal" className="deal-journal" tabIndex={0}>
            <ActivityLog />
          </Tabs.Content>
        )}
      </Tabs.Root>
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
                  <br />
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
