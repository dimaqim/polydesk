"use client";
import * as Tabs from "@radix-ui/react-tabs";
import { appendMatchTab, matchTabs } from "@/domain/trade-tabs";
import { MarketTabs } from "./market-tabs";
import {
  eventKey,
  eventTitle,
  isRequestedMarket,
} from "@/domain/market-groups";
import { parseMarketUrl } from "@/domain/market-url";
import { useWorkspace } from "@/domain/store";
import type { Market } from "@/domain/types";
import { ru } from "@/lib/locale";
import { ArrowUpRight, Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { CounterText } from "./counter-text";
import { OrderQueuePanel } from "./order-queue";
import { TradeActivity } from "./trade-activity";
import { TradeCatalog } from "./trade-catalog";
import { TradeComposer } from "./trade-composer";
import {
  Button,
  cents,
  Empty,
  ErrorMessage,
  Input,
  Modal,
  Panel,
  PanelHead,
} from "./ui";
import { useMarketStream } from "./use-market-stream";
import { useMobile } from "./use-mobile";
import { useTradeDraft } from "./use-trade-draft";
async function requestPublicMarket(
  input: string,
  signal: AbortSignal,
  details = false,
) {
  const response = await fetch(
    `/api/markets?url=${encodeURIComponent(input)}&details=${details ? "1" : "0"}`,
    {
      signal,
      cache: "no-store",
    },
  );
  const result = await response.json();
  if (!response.ok)
    throw Error(result.error ?? "Не удалось загрузить рынок Polymarket.");
  const markets = (result.markets as Market[]).filter(isRequestedMarket);
  const selected =
    markets.find((m) => m.id === result.selectedId) ?? markets[0];
  if (!selected)
    throw Error(
      "Нет поддерживаемых исходов: для баскетбола нужен победитель матча, для киберспорта — победитель матча или карты.",
    );
  return {
    markets,
    selectedId: selected.id,
    selected,
    truncated: result.truncated,
  };
}
export function TradeWorkspace() {
  const markets = useWorkspace((state) => state.data.markets);
  return markets.some(isRequestedMarket) ? (
    <LoadedTradeWorkspace />
  ) : (
    <EmptyTradeWorkspace />
  );
}
function EmptyTradeWorkspace() {
  const [view, updateView] = useTradeDraft("view");
  const url = view.url ?? "";
  const setUrl = (url: string) => updateView({ url });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function open(event: React.FormEvent) {
    event.preventDefault();
    const workspace = useWorkspace.getState().workspaceId;
    setBusy(true);
    setError("");
    try {
      parseMarketUrl(url);
      const result = await requestPublicMarket(url, AbortSignal.timeout(25000));
      if (useWorkspace.getState().workspaceId !== workspace) return;
      useWorkspace.getState().addMarkets(result.markets, result.selectedId);
      updateView({
        marketId: result.selectedId,
        outcomeId: result.selected.outcomes[0].id,
        eventTabs: [eventKey(result.selected)],
      });
      await useWorkspace.getState().flush();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Не удалось открыть рынок.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel className="empty-trade-panel">
      <div className="panel-head">
        <div>
          <h2>Откройте рынок Polymarket</h2>
        </div>
      </div>
      <form className="market-url" onSubmit={open}>
        <Link2 size={18} />
        <Input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
          aria-label="Ссылка на рынок Polymarket"
          placeholder="https://polymarket.com/…"
        />
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Загружаем…" : "Открыть рынок"}
          <ArrowUpRight size={16} />
        </Button>
      </form>
      <ErrorMessage>{error}</ErrorMessage>
      <Empty
        title="Ваш список рынков пока пуст"
        description="Здесь появятся добавленные вами события с исходами и текущими ценами."
      />
    </Panel>
  );
}
function LoadedTradeWorkspace() {
  const mobile = useMobile();
  const [composerOpen, setComposerOpen] = useState(false);
  const s = useWorkspace((x) => x.data);
  const [view, updateView] = useTradeDraft("view");
  const marketId = view.marketId ?? "";
  const setMarketId = (marketId: string) => updateView({ marketId });
  const availableMarkets = s.markets.filter(
    (m) => !s.hiddenMarkets.includes(m.id) && isRequestedMarket(m),
  );
  const tabs = matchTabs(availableMarkets, view.eventTabs);
  const tabKeys = tabs.map((tab) => tab.key);
  const requestedMarket = availableMarkets.find((m) => m.id === marketId);
  const activeKey =
    requestedMarket && tabKeys.includes(eventKey(requestedMarket))
      ? eventKey(requestedMarket)
      : tabs[0]?.key;
  const visibleMarkets = availableMarkets.filter(
    (m) => eventKey(m) === activeKey,
  );
  const market =
    visibleMarkets.find((m) => m.id === marketId) ??
    visibleMarkets.find(
      (m) => m.id === (activeKey ? view.tabMarketIds?.[activeKey] : undefined),
    ) ??
    visibleMarkets[0] ??
    s.markets.find(isRequestedMarket)!;
  const [adding, setAdding] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: "market" | "event";
    id: string;
  } | null>(null);
  const deletingEvent = deleteTarget?.kind === "event";
  const deletingMarkets = s.markets.filter((item) =>
    deletingEvent
      ? eventKey(item) === deleteTarget?.id
      : item.id === deleteTarget?.id,
  );
  const outcomeId =
    view.outcomeId ??
    s.settings.tradeDrafts?.[market.id]?.outcomeId ??
    market.outcomes[0].id;
  const setOutcomeId = (outcomeId: string) => updateView({ outcomeId });
  const outcome =
    market.outcomes.find((o) => o.id === outcomeId) ?? market.outcomes[0];
  const url = view.url ?? "";
  const setUrl = (url: string) => updateView({ url });
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [error, setError] = useState("");
  const [quoteError, setQuoteError] = useState("");
  const feed = useMarketStream(market, visibleMarkets);
  const changeMarket = (m: Market) => {
    updateView({
      marketId: m.id,
      eventTabs: tabKeys,
      tabMarketIds: {
        ...Object.fromEntries(
          Object.entries(view.tabMarketIds ?? {}).filter(([key]) =>
            tabKeys.includes(key),
          ),
        ),
        [eventKey(m)]: m.id,
      },
      outcomeId:
        useWorkspace.getState().data.settings.tradeDrafts?.[m.id]?.outcomeId ??
        m.outcomes[0].id,
    });
    setError("");
    setQuoteError("");
  };
  async function openMarket(input = url) {
    if (loadingMarket) return;
    const workspace = useWorkspace.getState().workspaceId;
    setError("");
    setLoadingMarket(true);
    try {
      const parsed = parseMarketUrl(input);
      if (!tabKeys.includes(parsed.eventSlug) && tabKeys.length >= 10)
        throw Error(
          "Открыто 10 матчей. Закройте одну вкладку, чтобы добавить ещё.",
        );
      const result = await requestPublicMarket(
        input,
        AbortSignal.timeout(25000),
      );
      if (useWorkspace.getState().workspaceId !== workspace) return;
      useWorkspace.getState().addMarkets(result.markets, result.selectedId);
      updateView({
        marketId: result.selectedId,
        outcomeId: result.selected.outcomes[0].id,
        eventTabs: appendMatchTab(tabKeys, result.selected),
        tabMarketIds: {
          ...Object.fromEntries(
            Object.entries(view.tabMarketIds ?? {}).filter(([key]) =>
              tabKeys.includes(key),
            ),
          ),
          [eventKey(result.selected)]: result.selectedId,
        },
      });
      setAdding(false);
      await useWorkspace.getState().flush();
      if (result.truncated)
        setError(
          "Загружены первые 50 рынков события. Для другого исхода вставьте прямую ссылку на его рынок.",
        );
    } catch (error) {
      setError(
        error instanceof Error && error.name !== "TimeoutError"
          ? error.message
          : "Polymarket не ответил вовремя. Повторите попытку.",
      );
    } finally {
      setLoadingMarket(false);
    }
  }
  useEffect(() => {
    if (!activeKey || market.source !== "polymarket" || loadingMarket) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      if (controller.signal.aborted) return;
      if (document.visibilityState === "visible") {
        try {
          const result = await requestPublicMarket(
            `https://polymarket.com/event/${market.eventSlug ?? market.slug}/${market.slug}`,
            AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
            false,
          );
          if (controller.signal.aborted) return;
          // The store preserves stream books and catalog removals for every refresh path.
          useWorkspace.getState().addMarkets(result.markets);
          setQuoteError("");
        } catch {
          if (controller.signal.aborted) return;
          setQuoteError(
            "Не удалось обновить сведения о событии. Поток котировок подключается независимо.",
          );
        }
      }
      if (market.status !== "Closed")
        timer = setTimeout(() => void refresh(), 60000);
    };
    // Render event metadata first; enrich history/books without blocking opening.
    timer = setTimeout(() => void refresh(), 0);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    activeKey,
    market.id,
    market.source,
    market.slug,
    market.eventSlug,
    market.status,
    loadingMarket,
  ]);
  function selectTab(key: string) {
    const selected =
      availableMarkets.find(
        (m) => eventKey(m) === key && m.id === view.tabMarketIds?.[key],
      ) ?? availableMarkets.find((m) => eventKey(m) === key);
    if (selected) changeMarket(selected);
  }
  function closeTab(key: string) {
    const next = tabKeys.filter((id) => id !== key);
    const replacement = next[Math.min(tabKeys.indexOf(key), next.length - 1)];
    const selected =
      availableMarkets.find(
        (m) =>
          eventKey(m) === replacement &&
          m.id === view.tabMarketIds?.[replacement],
      ) ?? availableMarkets.find((m) => eventKey(m) === replacement);
    updateView({
      eventTabs: next,
      ...(key === activeKey
        ? {
            marketId: selected?.id ?? "",
            outcomeId: selected?.outcomes[0].id ?? "",
          }
        : {}),
    });
  }
  return (
    <Tabs.Root
      className="trade-event-workspace"
      value={activeKey ?? "empty"}
      onValueChange={selectTab}
    >
      <MarketTabs
        tabs={tabs}
        activeKey={activeKey}
        onAdd={() => {
          setError("");
          setUrl("");
          setAdding(true);
        }}
        onClose={closeTab}
      />
      <Tabs.Content
        value={activeKey ?? "empty"}
        className="trade-event-content"
      >
        <ErrorMessage>{adding ? "" : error}</ErrorMessage>
        <OrderQueuePanel />
        <CounterText>
          {visibleMarkets.length ? (
            <div className="trade-layout">
              <Panel className="market-catalog">
                <PanelHead
                  title="Матчи и исходы"
                  action={
                    <span
                      className="market-count"
                      role="status"
                      aria-live="off"
                      data-feed-status={
                        market.status === "Closed" ? "closed" : feed.status
                      }
                      title={
                        quoteError || "Цены исходов обновляются из Polymarket"
                      }
                    >
                      {market.status === "Closed"
                        ? "Завершён"
                        : feed.status === "live"
                          ? feed.transport === "snapshot"
                            ? "Цены (резервный канал)"
                            : "Цены онлайн"
                          : feed.status === "offline"
                            ? "Нет связи"
                            : feed.status === "reconnecting"
                              ? "Восстанавливаем связь"
                              : "Подключаем цены…"}
                    </span>
                  }
                />
                <TradeCatalog
                  markets={visibleMarkets}
                  selected={market}
                  onSelect={changeMarket}
                  onDelete={(id) => setDeleteTarget({ kind: "market", id })}
                  onDeleteEvent={(id) => setDeleteTarget({ kind: "event", id })}
                />
              </Panel>
              <div className="trade-center">
                <TradeActivity market={market} />
              </div>
              {!mobile && (
                <TradeComposer
                  key={market.id}
                  marketId={market.id}
                  outcomeId={outcome.id}
                  onOutcome={setOutcomeId}
                />
              )}
            </div>
          ) : (
            <Panel>
              <Empty
                title="Откройте матч"
                description="Нажмите плюс над рабочей областью и добавьте ссылку Polymarket."
              />
            </Panel>
          )}
        </CounterText>
        <CounterText>
          {mobile && visibleMarkets.length > 0 && (
            <>
              <div className="mobile-trade-action">
                <div>
                  <span>{ru(outcome.name)}</span>
                  <strong>{ru(cents(outcome.price))}</strong>
                </div>
                <Button variant="buy" onClick={() => setComposerOpen(true)}>
                  {ru("Place an order")}
                  <ArrowUpRight size={16} />
                </Button>
              </div>
              <Modal
                open={composerOpen}
                onClose={() => setComposerOpen(false)}
                title={ru("Trade this market")}
                description={ru(market.shortName)}
                className="mobile-order-dialog"
              >
                <TradeComposer
                  key={market.id}
                  marketId={market.id}
                  outcomeId={outcome.id}
                  onOutcome={setOutcomeId}
                  onComplete={() => setComposerOpen(false)}
                />
              </Modal>
            </>
          )}
        </CounterText>
        <Modal
          open={!!deleteTarget}
          onClose={() => setDeleteTarget(null)}
          title={deletingEvent ? "Удалить событие?" : "Удалить рынок?"}
          description={
            deletingEvent
              ? "Событие и все его рынки будут убраны из списка. Открытые позиции и история заявок сохранятся."
              : "Рынок будет убран из списка. Открытые позиции и история заявок сохранятся."
          }
        >
          <p className="delete-market-name">
            {ru(
              deletingMarkets[0]
                ? deletingEvent
                  ? eventTitle(deletingMarkets[0])
                  : deletingMarkets[0].name
                : "",
            )}
          </p>
          <div className="dialog-actions">
            <Button onClick={() => setDeleteTarget(null)}>Отмена</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (deleteTarget) {
                  try {
                    if (deletingEvent)
                      useWorkspace.getState().hideEvent(deleteTarget.id);
                    else useWorkspace.getState().hideMarket(deleteTarget.id);
                    const removed = new Set(deletingMarkets.map((m) => m.id));
                    if (removed.has(market.id)) {
                      const next = availableMarkets.find(
                        (m) =>
                          tabKeys.includes(eventKey(m)) && !removed.has(m.id),
                      );
                      setMarketId(next?.id ?? "");
                      sessionStorage.setItem("pd-market", next?.id ?? "");
                    }
                    setDeleteTarget(null);
                  } catch (error) {
                    setError((error as Error).message);
                  }
                }
              }}
            >
              {deletingEvent ? "Удалить событие" : "Удалить рынок"}
            </Button>
          </div>
        </Modal>
      </Tabs.Content>
      <Modal
        open={adding}
        onClose={() => {
          if (!loadingMarket) {
            setAdding(false);
            setError("");
          }
        }}
        title="Добавить матч"
        description="Вставьте ссылку на матч или рынок Polymarket."
      >
        <form
          className="add-match-form"
          onSubmit={(event) => {
            event.preventDefault();
            void openMarket();
          }}
        >
          <label className="field">
            <span>Ссылка Polymarket</span>
            <Input
              aria-label="Ссылка на рынок Polymarket"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              required
              placeholder="https://polymarket.com/…"
              autoFocus
              disabled={loadingMarket}
            />
          </label>
          <ErrorMessage>{error}</ErrorMessage>
          <div className="dialog-actions">
            <Button
              onClick={() => {
                setAdding(false);
                setError("");
              }}
              disabled={loadingMarket}
            >
              Отмена
            </Button>
            <Button type="submit" variant="primary" disabled={loadingMarket}>
              {loadingMarket ? "Загружаем…" : "Открыть рынок"}
            </Button>
          </div>
        </form>
      </Modal>
    </Tabs.Root>
  );
}
