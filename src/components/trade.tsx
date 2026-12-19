"use client";
import {
  eventKey,
  eventTitle,
  isRequestedMarket,
} from "@/domain/market-groups";
import { parseMarketUrl } from "@/domain/market-url";
import { findMarket } from "@/domain/portfolio";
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
        description="Здесь появятся добавленные вами события с реальными котировками и стаканом."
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
  const visibleMarkets = s.markets.filter(
    (m) => !s.hiddenMarkets.includes(m.id) && isRequestedMarket(m),
  );
  const market =
    visibleMarkets.find((m) => m.id === marketId) ??
    visibleMarkets[0] ??
    s.markets.find(isRequestedMarket)!;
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
      parseMarketUrl(input);
      let local: Market | undefined;
      try {
        local = findMarket(input, s);
      } catch {
        /* Fetch valid links outside the local demo catalog. */
      }
      if (local && local.source !== "polymarket") {
        useWorkspace.getState().addMarkets(structuredClone([local]), local.id);
        changeMarket(local);
        return;
      }
      const result = await requestPublicMarket(
        input,
        AbortSignal.timeout(25000),
      );
      if (useWorkspace.getState().workspaceId !== workspace) return;
      useWorkspace.getState().addMarkets(result.markets, result.selectedId);
      changeMarket(result.selected);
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
    if (market.source !== "polymarket" || loadingMarket) return;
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
    market.id,
    market.source,
    market.slug,
    market.eventSlug,
    market.status,
    loadingMarket,
  ]);
  return (
    <>
      <div className="market-url">
        <Link2 size={17} />
        <Input
          aria-label={ru("Polymarket market URL")}
          placeholder="Ссылка на событие Polymarket"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void openMarket();
          }}
        />
        <Button
          onClick={() => void openMarket()}
          disabled={loadingMarket}
          aria-busy={loadingMarket}
        >
          {loadingMarket ? "Загрузка…" : ru("Open market")}
          <ArrowUpRight size={15} />
        </Button>
      </div>
      <ErrorMessage>{ru(error)}</ErrorMessage>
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
                          ? "Цены · резервный канал"
                          : "Цены · онлайн"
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
              title="Добавьте первый рынок"
              description="Вставьте ссылку Polymarket в поле выше."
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
                    const next = visibleMarkets.find((m) => !removed.has(m.id));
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
    </>
  );
}
