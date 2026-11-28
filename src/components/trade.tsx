"use client";
import { CounterText } from "./counter-text";
import { round, uid } from "@/domain/utils";
import {
  available,
  execute,
  findMarket,
  getOutcome,
  portfolio,
} from "@/domain/engine";
import { parseMarketUrl } from "@/domain/market-url";
import { useWorkspace } from "@/domain/store";
import type {
  Market,
  Order,
  OrderRequest,
  OrderType,
  Side,
  TIF,
} from "@/domain/types";
import { orderTypeName, ru } from "@/lib/locale";
import {
  ArrowDownUp,
  ArrowUpRight,
  ExternalLink,
  Link2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import {
  Badge,
  Button,
  cents,
  dateTime,
  DetailRow,
  Empty,
  ErrorMessage,
  Field,
  IconButton,
  Input,
  MarketMark,
  Modal,
  money,
  number,
  Panel,
  PanelHead,
  SearchBox,
  Select,
  Status,
  Tabs,
} from "./ui";
import { useMobile } from "./use-mobile";
import { useMarketStream } from "./use-market-stream";
import { WalletSelector } from "./wallet-selector";
const Chart = dynamic(() => import("./chart"), {
  ssr: false,
  loading: () => <div className="chart-skeleton" />,
});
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
  const selected = (result.markets as Market[]).find(
    (m) => m.id === result.selectedId,
  );
  if (!selected) throw Error("В ответе Polymarket нет выбранного рынка.");
  return {
    markets: result.markets as Market[],
    selectedId: selected.id,
    selected,
    truncated: result.truncated,
  };
}
export function TradeComposer({
  marketId = "btc",
  outcomeId,
  compact = false,
  onOutcome,
  onComplete,
  onMarket,
}: {
  marketId?: string;
  outcomeId?: string;
  compact?: boolean;
  onOutcome?: (id: string) => void;
  onComplete?: () => void;
  onMarket?: (id: string) => void;
}) {
  const s = useWorkspace((x) => x.data);
  const act = useWorkspace();
  const market = s.markets.find((m) => m.id === marketId)!;
  const [ownOutcome, setOwnOutcome] = useState(market.outcomes[0].id);
  const selectedOutcome =
    outcomeId ??
    (market.outcomes.some((o) => o.id === ownOutcome)
      ? ownOutcome
      : market.outcomes[0].id);
  const outcome = market.outcomes.find((o) => o.id === selectedOutcome)!;
  const [side, setSide] = useState<Side>("Buy");
  const [type, setType] = useState<OrderType>(s.settings.defaultOrderType);
  const [amount, setAmount] = useState(String(s.settings.defaultAmount));
  const [allocation, setAllocation] = useState("Per wallet");
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [limit, setLimit] = useState(String(round(outcome.price - 0.02)));
  const pricedOutcome = useRef(outcome.id);
  useEffect(() => {
    if (pricedOutcome.current === outcome.id) return;
    pricedOutcome.current = outcome.id;
    setLimit(String(round(Math.max(0.01, outcome.price - 0.02))));
  }, [outcome.id, outcome.price]);
  const [tif, setTif] = useState<TIF>(type === "Market" ? "FAK" : "GTC");
  const [maxPrice, setMaxPrice] = useState(".99");
  const [slippage, setSlippage] = useState(String(s.settings.slippage));
  const [expires, setExpires] = useState("");
  const [preview, setPreview] = useState<{
    request: OrderRequest;
    orders: Order[];
  } | null>(null);
  const [results, setResults] = useState<Order[] | null>(null);
  const [receipts, setReceipts] = useState<
    { walletId: string; orderId?: string; error?: string }[]
  >([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ids = s.selectedWallets;
  const selected = s.wallets.filter((w) => ids.includes(w.id));
  const amountNum = Number(amount);
  const allocations = selected.map((w) => ({
    walletId: w.id,
    amount: round(
      allocation === "Total budget"
        ? amountNum / Math.max(1, selected.length)
        : allocation === "% available"
          ? (available(s, w.id) * amountNum) / 100
          : allocation === "Custom"
            ? Number(custom[w.id] ?? 0)
            : amountNum,
    ),
  }));
  const budget = allocations.reduce((n, a) => n + a.amount, 0);
  const feeRate = s.settings.feeBps / 10000;
  const best =
    side === "Buy"
      ? (outcome.asks[0]?.price ?? outcome.price)
      : (outcome.bids[0]?.price ?? outcome.price);
  const price = type === "Limit" ? Number(limit) : best;
  const quantity =
    side === "Buy" ? budget / (Math.max(0.01, price) * (1 + feeRate)) : budget;
  const funds = selected.reduce((n, w) => n + available(s, w.id), 0);
  const insufficient = allocations.filter(
    (a) => side === "Buy" && a.amount > available(s, a.walletId),
  );
  function changeType(v: OrderType) {
    setType(v);
    setTif(v === "Market" ? "FAK" : "GTC");
  }
  function review() {
    setError("");
    try {
      const request: OrderRequest = {
        id: uid(),
        marketId,
        outcomeId: selectedOutcome,
        side,
        type,
        tif,
        limitPrice: Number(limit),
        maxPrice: Number(maxPrice),
        slippage: Number(slippage),
        expires:
          tif === "GTD" && expires
            ? new Date(expires).toISOString()
            : undefined,
        allocations,
      };
      const next = execute(s, request);
      setPreview({
        request,
        orders: next.orders.filter((o) => o.batchId === request.id),
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function confirm() {
    if (!preview || busy) return;
    setBusy(true);
    setError("");
    try {
      const accepted = await act.execute(preview.request);
      setReceipts(accepted);
      setResults(
        useWorkspace
          .getState()
          .data.orders.filter((o) => o.batchId === preview.request.id),
      );
      setPreview(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Panel className={`composer ${compact ? "quick-composer" : ""}`}>
        <PanelHead
          title={ru(compact ? "Quick trade" : "Place an order")}
          action={<Badge>{ru("Demo")}</Badge>}
        />
        <div className="composer-body">
          {compact && (
            <div className="quick-market">
              <MarketMark
                symbol={market.symbol}
                image={market.icon}
                color={market.color}
              />
              <div>
                <Select
                  aria-label={ru("Quick trade market")}
                  value={marketId}
                  onChange={(e) => onMarket?.(e.target.value)}
                >
                  {s.markets.map((m) => (
                    <option value={m.id} key={m.id}>
                      {ru(m.shortName)}
                    </option>
                  ))}
                </Select>
                <span>{ru(market.category)}</span>
              </div>
            </div>
          )}
          <Tabs
            values={["Buy", "Sell"] as Side[]}
            value={side}
            onChange={(v) => {
              setSide(v);
              setMaxPrice(v === "Buy" ? ".99" : ".01");
            }}
            label={ru("Trade side")}
          />
          {compact ? (
            <div
              className="composer-outcomes"
              role="group"
              aria-label={ru("Outcome")}
            >
              {market.outcomes.map((o) => (
                <button
                  key={o.id}
                  aria-pressed={selectedOutcome === o.id}
                  className={selectedOutcome === o.id ? "selected" : ""}
                  onClick={() => {
                    setOwnOutcome(o.id);
                    onOutcome?.(o.id);
                  }}
                >
                  <span>{ru(o.name)}</span>
                  <strong>
                    <CounterText>{ru(cents(o.price))}</CounterText>
                  </strong>
                </button>
              ))}
            </div>
          ) : (
            <Field label={ru("Outcome")}>
              <Select
                aria-label={ru("Outcome")}
                value={selectedOutcome}
                onChange={(e) => {
                  setOwnOutcome(e.target.value);
                  onOutcome?.(e.target.value);
                  const o = market.outcomes.find(
                    (o) => o.id === e.target.value,
                  )!;
                  setLimit(String(round(o.price - 0.02)));
                }}
              >
                {market.outcomes.map((o) => (
                  <option key={o.id} value={o.id}>
                    {ru(o.name)} · {ru(cents(o.price))}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <div className="two-fields">
            <Field label={ru("Order type")}>
              <Select
                aria-label={ru("Order type")}
                value={type}
                onChange={(e) => changeType(e.target.value as OrderType)}
              >
                <option value={"Market"}>{ru("Market")}</option>
                <option value={"Limit"}>{ru("Limit")}</option>
              </Select>
            </Field>
            <Field label={ru("Time in force")}>
              <Select
                aria-label={ru("Time in force")}
                value={tif}
                onChange={(e) => setTif(e.target.value as TIF)}
              >
                {(type === "Market" ? ["FAK", "FOK"] : ["GTC", "GTD"]).map(
                  (t) => (
                    <option key={t} value={t}>
                      {ru(t)}
                    </option>
                  ),
                )}
              </Select>
            </Field>
          </div>
          {type === "Limit" && (
            <Field label={ru("Limit price · USD")}>
              <Input
                aria-label={ru("Limit price")}
                type="number"
                min="0.01"
                max="0.99"
                step="0.01"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              />
            </Field>
          )}
          {tif === "GTD" && (
            <Field label={ru("Expiration · local time")}>
              <Input
                aria-label={ru("Order expiration")}
                type="datetime-local"
                value={expires}
                onChange={(e) => setExpires(e.target.value)}
              />
            </Field>
          )}
          <Field label={ru("Allocation")}>
            <Select
              aria-label={ru("Allocation mode")}
              value={allocation}
              onChange={(e) => {
                if (e.target.value === "Custom" && allocation !== "Custom")
                  setCustom(
                    Object.fromEntries(
                      allocations.map((a) => [a.walletId, String(a.amount)]),
                    ),
                  );
                setAllocation(e.target.value);
              }}
            >
              {(side === "Sell"
                ? ["Per wallet", "Total budget", "Custom"]
                : ["Per wallet", "Total budget", "% available", "Custom"]
              ).map((v) => (
                <option key={v} value={v}>
                  {ru(v)}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={ru(
              allocation === "% available"
                ? "Available balance · %"
                : side === "Buy"
                  ? "Amount · USDC"
                  : "Quantity · shares",
            )}
          >
            <div className="amount-input">
              <Input
                aria-label={ru("Trade amount")}
                type="number"
                inputMode="decimal"
                min="0"
                max={allocation === "% available" ? 100 : undefined}
                step="any"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  if (allocation === "Custom") setAllocation("Per wallet");
                }}
              />
              <span>
                {ru(
                  allocation === "% available"
                    ? "%"
                    : side === "Buy"
                      ? "USDC"
                      : "shares",
                )}
              </span>
            </div>
          </Field>
          <WalletSelector
            ids={ids}
            onChange={act.select}
            allocation={{
              unit: side === "Buy" ? "USDC" : "доли",
              values: Object.fromEntries(
                s.wallets.map((w) => [
                  w.id,
                  allocation === "Custom"
                    ? (custom[w.id] ?? "")
                    : (allocations
                        .find((a) => a.walletId === w.id)
                        ?.amount.toString() ?? ""),
                ]),
              ),
              onChange: (id, value) => {
                setCustom({
                  ...custom,
                  ...Object.fromEntries(
                    allocations.map((a) => [a.walletId, String(a.amount)]),
                  ),
                  [id]: value,
                });
                setAllocation("Custom");
              },
            }}
          />
          {!compact && (
            <details className="advanced">
              <summary>{ru("Execution settings")}</summary>
              <div className="two-fields">
                <Field
                  label={ru(
                    side === "Buy"
                      ? "Maximum price · USD"
                      : "Minimum price · USD",
                  )}
                >
                  <Input
                    aria-label={ru("Worst allowed price")}
                    type="number"
                    min=".01"
                    max=".99"
                    step=".01"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                  />
                </Field>
                <Field label={ru("Max slippage · %")}>
                  <Input
                    aria-label={ru("Max slippage")}
                    type="number"
                    min="0"
                    max="100"
                    value={slippage}
                    onChange={(e) => setSlippage(e.target.value)}
                  />
                </Field>
              </div>
            </details>
          )}
          <div className="trade-estimate">
            <DetailRow
              label={ru(side === "Buy" ? "Available funds" : "Available cash")}
            >
              <CounterText>{ru(money(funds))}</CounterText>
            </DetailRow>
            <DetailRow
              label={ru(side === "Buy" ? "Total budget" : "Total shares")}
            >
              <CounterText>
                {ru(side === "Buy" ? money(budget) : number(budget))}
              </CounterText>
            </DetailRow>
            <DetailRow label={ru("Estimated shares")}>
              <CounterText>{ru(number(quantity))}</CounterText>
            </DetailRow>
            <DetailRow label={ru(`Demo fee · ${number(feeRate * 100)}%`)}>
              <CounterText>
                {ru(
                  money(
                    ((side === "Buy" ? budget : budget * price) * feeRate) /
                      (1 + feeRate),
                  ),
                )}
              </CounterText>
            </DetailRow>
          </div>
          {insufficient.length > 0 && (
            <div className="inline-warning">
              Недостаточно средств на кошельках:{" "}
              <CounterText>{insufficient.length}</CounterText>. Проверьте
              отдельные результаты.
            </div>
          )}
          <ErrorMessage>{ru(error)}</ErrorMessage>
          <Button
            variant={side === "Buy" ? "buy" : "danger"}
            className="full"
            disabled={
              market.status === "Closed" ||
              market.acceptingOrders === false ||
              !ids.length ||
              !Number.isFinite(budget) ||
              budget <= 0 ||
              (allocation === "% available" && amountNum > 100)
            }
            onClick={review}
          >
            {market.status === "Closed"
              ? "Рынок закрыт"
              : market.acceptingOrders === false
                ? "Приём заявок приостановлен"
                : side === "Buy"
                  ? "Проверить покупку"
                  : "Проверить продажу"}
            <ArrowUpRight size={16} />
          </Button>
        </div>
      </Panel>
      <Modal
        open={!!preview}
        onClose={() => {
          if (!busy) setPreview(null);
        }}
        title={ru("Order preview")}
        description={ru(
          "Review the simulated result for each wallet before confirming.",
        )}
        wide
      >
        <CounterText>
          {preview && (
            <>
              <div className="preview-market">
                <MarketMark
                  symbol={market.symbol}
                  image={market.icon}
                  color={market.color}
                />
                <div>
                  <h3>{ru(market.name)}</h3>
                  <span>
                    {ru(side)} {ru(outcome.name)} · {orderTypeName(type)} ·{" "}
                    {ru(tif)}
                  </span>
                </div>
              </div>
              <div className="preview-stats">
                <DetailRow label={ru("Total allocation")}>
                  {ru(
                    side === "Buy" ? money(budget) : `${number(budget)} shares`,
                  )}
                </DetailRow>
                <DetailRow label={ru("Estimated filled shares")}>
                  {ru(number(preview.orders.reduce((n, o) => n + o.filled, 0)))}
                </DetailRow>
                <DetailRow label={ru("Estimated fees")}>
                  {ru(money(preview.orders.reduce((n, o) => n + o.fee, 0)))}
                </DetailRow>
                <DetailRow label={ru("Exposure after execution")}>
                  {ru(money(portfolio(execute(s, preview.request)).exposure))}
                </DetailRow>
              </div>
              <div className="preview-rows">
                {preview.orders.map((o) => (
                  <div className="preview-row" key={o.id}>
                    <div>
                      <strong>
                        {ru(s.wallets.find((w) => w.id === o.walletId)?.name)}
                      </strong>
                      <small>
                        {ru(
                          o.filled
                            ? `${number(o.filled)} shares at ${cents(o.averagePrice)}`
                            : `Limit ${cents(o.price)}`,
                        )}
                      </small>
                    </div>
                    <div>
                      <strong>
                        {ru(
                          side === "Buy"
                            ? money(
                                preview.request.allocations.find(
                                  (a) => a.walletId === o.walletId,
                                )!.amount,
                              )
                            : `${number(o.quantity)} shares`,
                        )}
                      </strong>
                      <Status status={o.status} />
                    </div>
                    {ru(o.reason && <p>{ru(o.reason)}</p>)}
                    <p>
                      {ru("Remaining available:")}
                      {ru(" ")}
                      {ru(
                        money(
                          available(execute(s, preview.request), o.walletId),
                        ),
                      )}
                    </p>
                  </div>
                ))}
              </div>
              <p className="muted fine">
                {ru(
                  "Wallets execute independently in selection order against shared demo liquidity. Fee, price and risk constraints are applied separately.",
                )}
              </p>
              <ErrorMessage>{ru(error)}</ErrorMessage>
              <div className="dialog-actions">
                <Button onClick={() => setPreview(null)} disabled={busy}>
                  {ru("Back")}
                </Button>
                <Button variant="primary" onClick={confirm} disabled={busy}>
                  {ru(busy ? "Processing…" : "Confirm Demo Order")}
                </Button>
              </div>
            </>
          )}
        </CounterText>
      </Modal>
      <Modal
        open={!!results}
        onClose={() => setResults(null)}
        title={ru("Execution results")}
        description={ru(
          "Individual wallet outcomes from your demo order batch.",
        )}
        wide
      >
        {results && (
          <>
            <div className="result-summary">
              <ShieldCheck size={26} />
              <div>
                <h3>
                  <CounterText>
                    {results.filter((o) => o.status === "Filled").length}
                  </CounterText>
                  {ru(" of")}
                  {ru(" ")}
                  <CounterText>{results.length}</CounterText>
                  {ru(" fully filled")}
                </h3>
                <p>
                  <CounterText>
                    {results.filter((o) => o.status === "Partial").length}
                  </CounterText>
                  {ru(" ")}
                  {ru("partial,")}
                  {ru(" ")}
                  <CounterText>
                    {results.filter((o) => o.active).length}
                  </CounterText>
                  {ru(" pending,")}
                  {ru(" ")}
                  <CounterText>
                    {results.filter((o) => o.status === "Rejected").length}
                  </CounterText>
                  {ru(" ")}
                  {ru("rejected")}
                </p>
              </div>
            </div>
            <div className="preview-rows">
              {receipts
                .filter(
                  (r) => !r.orderId || !results.some((o) => o.id === r.orderId),
                )
                .map((receipt, index) => (
                  <div className="preview-row" key={`receipt-${index}`}>
                    <strong>
                      {s.wallets.find((w) => w.id === receipt.walletId)?.name}
                    </strong>
                    <p>
                      {receipt.orderId
                        ? `Принято Polymarket. Статус исполнения обновится после подтверждения: ${receipt.orderId}`
                        : receipt.error}
                    </p>
                  </div>
                ))}
              {results.map((o) => (
                <div className="preview-row" key={o.id}>
                  <strong>
                    {ru(s.wallets.find((w) => w.id === o.walletId)?.name)}
                  </strong>
                  <Status status={o.status} />
                  <p>
                    <CounterText>{ru(number(o.filled))}</CounterText> /{" "}
                    <CounterText>{ru(number(o.quantity))}</CounterText>
                    {ru(" shares · Fee")}
                    {ru(" ")}
                    <CounterText>{ru(money(o.fee))}</CounterText>
                    <CounterText>
                      {ru(
                        o.averagePrice > 0
                          ? ` · Avg ${cents(o.averagePrice)}`
                          : "",
                      )}
                    </CounterText>
                  </p>
                  {ru(o.reason && <p>{ru(o.reason)}</p>)}
                  <p>
                    {ru("Order ")}
                    {ru(o.id.slice(0, 8))}
                  </p>
                </div>
              ))}
            </div>
            <div className="dialog-actions">
              <Button
                variant="primary"
                onClick={() => {
                  setResults(null);
                  onComplete?.();
                }}
              >
                {ru("Done")}
              </Button>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
export function TradeWorkspace() {
  const markets = useWorkspace((state) => state.data.markets);
  return markets.length ? <LoadedTradeWorkspace /> : <EmptyTradeWorkspace />;
}
function EmptyTradeWorkspace() {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function open(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      parseMarketUrl(url);
      const result = await requestPublicMarket(url, AbortSignal.timeout(25000));
      useWorkspace.getState().addMarkets(result.markets, result.selectedId);
      sessionStorage.setItem("pd-market", result.selectedId);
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
          <p>Вставьте ссылку на событие, спорт или киберспорт.</p>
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
  const [marketId, setMarketId] = useState(() =>
    typeof window !== "undefined"
      ? (sessionStorage.getItem("pd-market") ?? "btc")
      : "btc",
  );
  const visibleMarkets = s.markets.filter(
    (m) => !s.hiddenMarkets.includes(m.id),
  );
  const market =
    visibleMarkets.find((m) => m.id === marketId) ??
    visibleMarkets[0] ??
    s.markets[0];
  const [marketSearch, setMarketSearch] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [catalogWidth, setCatalogWidth] = useState(() =>
    typeof window === "undefined"
      ? 260
      : Math.min(
          440,
          Math.max(
            220,
            Number(localStorage.getItem("pd-catalog-width")) || 260,
          ),
        ),
  );
  const drag = useRef<{ x: number; width: number } | null>(null);
  useEffect(() => {
    localStorage.setItem("pd-catalog-width", String(catalogWidth));
  }, [catalogWidth]);
  const [outcomeId, setOutcomeId] = useState(market.outcomes[0].id);
  const outcome =
    market.outcomes.find((o) => o.id === outcomeId) ?? market.outcomes[0];
  const [url, setUrl] = useState("");
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [error, setError] = useState("");
  const [quoteError, setQuoteError] = useState("");
  const feed = useMarketStream(market, loadingMarket);
  const hasTokens = market.outcomes.every((o) => !!o.tokenId);
  const [period, setPeriod] = useState("1D");
  const [tab, setTab] = useState("Order book");
  const changeMarket = (m: Market) => {
    setMarketId(m.id);
    setOutcomeId(m.outcomes[0].id);
    sessionStorage.setItem("pd-market", m.id);
    setError("");
    setQuoteError("");
  };
  async function openMarket(input = url) {
    if (loadingMarket) return;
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
      useWorkspace.getState().addMarkets(result.markets, result.selectedId);
      changeMarket(result.selected);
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
            true,
          );
          if (controller.signal.aborted) return;
          // Refreshing must not undo a user's removal from the catalog.
          // Metadata refresh must never overwrite a newer WebSocket book or history.
          const current = useWorkspace.getState().data.markets;
          const merged = result.markets.map((next) => {
            const previous = current.find((m) => m.id === next.id);
            return previous &&
              hasTokens &&
              next.id === market.id &&
              next.status !== "Closed"
              ? {
                  ...next,
                  outcomes: next.outcomes.map((o) => {
                    const old = previous.outcomes.find((p) => p.id === o.id);
                    return old
                      ? {
                          ...o,
                          price:
                            old.bids.length || old.asks.length
                              ? old.price
                              : o.price,
                          bids: old.bids.length ? old.bids : o.bids,
                          asks: old.asks.length ? old.asks : o.asks,
                          history: [
                            ...new Map(
                              [...o.history, ...old.history].map((p) => [
                                p.time,
                                p,
                              ]),
                            ).values(),
                          ]
                            .sort((a, b) => a.time - b.time)
                            .slice(-10000),
                        }
                      : o;
                  }),
                }
              : next;
          });
          useWorkspace.getState().addMarkets(merged);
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
    hasTokens,
  ]);
  const data = (() => {
    const end = outcome.history.at(-1)?.time ?? 0;
    const duration =
      period === "1H"
        ? 3600e3
        : period === "6H"
          ? 6 * 3600e3
          : period === "1D"
            ? 24 * 3600e3
            : Infinity;
    const points = outcome.history.filter((p) => p.time >= end - duration);
    return period === "All"
      ? [
          ...new Map(
            points.map((p) => [new Date(p.time).toISOString().slice(0, 10), p]),
          ).values(),
        ]
      : points;
  })();
  return (
    <>
      <div className="market-url">
        <Link2 size={17} />
        <Input
          aria-label={ru("Polymarket market URL")}
          placeholder="Вставьте ссылку Polymarket — событие, спорт или киберспорт"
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
      <CounterText>
        {visibleMarkets.length ? (
          <div
            className="trade-layout"
            style={
              { "--catalog-width": `${catalogWidth}px` } as React.CSSProperties
            }
          >
            <Panel className="market-catalog">
              <PanelHead
                title="Мои рынки"
                action={
                  <span className="market-count">{visibleMarkets.length}</span>
                }
              />
              <SearchBox
                value={marketSearch}
                onChange={setMarketSearch}
                placeholder="Найти рынок…"
              />
              <div className="catalog-items">
                {visibleMarkets
                  .filter((m) =>
                    `${ru(m.name)} ${m.name}`
                      .toLowerCase()
                      .includes(marketSearch.toLowerCase()),
                  )
                  .map((m) => (
                    <div
                      className={`catalog-row ${m.id === market.id ? "active" : ""}`}
                      key={m.id}
                    >
                      <button
                        type="button"
                        aria-label={`Открыть рынок ${ru(m.name)}`}
                        className={`catalog-item ${m.id === market.id ? "active" : ""}`}
                        onClick={() =>
                          m.source === "polymarket"
                            ? void openMarket(
                                `https://polymarket.com/event/${m.eventSlug ?? m.slug}/${m.slug}`,
                              )
                            : changeMarket(m)
                        }
                      >
                        <MarketMark
                          symbol={m.symbol}
                          color={m.color}
                          image={m.icon}
                        />
                        <span className="catalog-market-text">
                          <strong>{ru(m.shortName)}</strong>
                          <small>
                            {ru(m.category)} · {cents(m.outcomes[0].price)}
                          </small>
                        </span>
                      </button>
                      <IconButton
                        label={`Удалить рынок ${ru(m.shortName)}`}
                        onClick={() => setDeleteId(m.id)}
                      >
                        <Trash2 size={16} />
                      </IconButton>
                    </div>
                  ))}
              </div>
              <div
                role="separator"
                tabIndex={0}
                aria-label="Ширина списка рынков"
                aria-orientation="vertical"
                aria-valuemin={220}
                aria-valuemax={440}
                aria-valuenow={catalogWidth}
                className="catalog-resizer"
                onPointerDown={(e) => {
                  drag.current = { x: e.clientX, width: catalogWidth };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (drag.current)
                    setCatalogWidth(
                      Math.max(
                        220,
                        Math.min(
                          440,
                          drag.current.width + e.clientX - drag.current.x,
                        ),
                      ),
                    );
                }}
                onPointerUp={(e) => {
                  drag.current = null;
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    e.currentTarget.releasePointerCapture(e.pointerId);
                }}
                onPointerCancel={() => {
                  drag.current = null;
                }}
                onKeyDown={(e) => {
                  if (
                    ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
                  ) {
                    e.preventDefault();
                    setCatalogWidth((w) =>
                      e.key === "Home"
                        ? 220
                        : e.key === "End"
                          ? 440
                          : Math.min(
                              440,
                              Math.max(
                                220,
                                w + (e.key === "ArrowRight" ? 16 : -16),
                              ),
                            ),
                    );
                  }
                }}
              />
            </Panel>
            <div className="trade-center">
              <Panel>
                <div className="market-header">
                  <div className="row">
                    <MarketMark
                      symbol={market.symbol}
                      image={market.icon}
                      color={market.color}
                    />
                    <Badge>{ru(market.category)}</Badge>
                    {market.eventState && (
                      <Badge
                        tone={
                          market.eventState === "Live" ? "positive" : "neutral"
                        }
                      >
                        {market.eventState === "Live"
                          ? "В эфире"
                          : market.eventState === "Upcoming"
                            ? "Скоро"
                            : "Событие завершено"}
                      </Badge>
                    )}
                    {market.status === "Closed" ? (
                      <Status status="Closed" />
                    ) : market.acceptingOrders === false ? (
                      <Badge tone="warning">Приём заявок приостановлен</Badge>
                    ) : (
                      <Status status="Open" />
                    )}
                  </div>
                  <h2>{ru(market.name)}</h2>
                  {market.source === "polymarket" && (
                    <div
                      className="public-market-note"
                      role="status"
                      aria-live="off"
                      data-feed-status={
                        market.status === "Closed" ? "closed" : feed.status
                      }
                    >
                      <span>
                        {market.status === "Closed"
                          ? "Рынок закрыт"
                          : !hasTokens
                            ? "Подключение потока котировок…"
                            : feed.status === "live"
                              ? "Прямой поток Polymarket"
                              : feed.status === "offline"
                                ? "Нет подключения к интернету"
                                : feed.status === "reconnecting"
                                  ? "Восстанавливаем поток котировок…"
                                  : "Подключение потока котировок…"}
                        {feed.updated && (
                          <>
                            {" "}
                            ·{" "}
                            {new Date(feed.updated).toLocaleTimeString(
                              "ru-RU",
                              {
                                timeZone: "Europe/Kyiv",
                              },
                            )}
                          </>
                        )}
                      </span>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          void openMarket(
                            `https://polymarket.com/event/${market.eventSlug ?? market.slug}/${market.slug}`,
                          )
                        }
                        disabled={loadingMarket}
                      >
                        Обновить
                      </Button>
                      <small>
                        {market.status === "Closed"
                          ? "Рынок завершён или закрыт. Новые заявки недоступны."
                          : quoteError ||
                            (feed.status === "live"
                              ? "Котировки и стакан обновляются при каждом изменении рынка."
                              : "Показаны последние полученные данные. Подключение восстановится автоматически.")}
                      </small>
                    </div>
                  )}
                  <p>
                    {market.starts && <>Начало {dateTime(market.starts)} · </>}
                    {ru("Ends")}
                    {ru(" ")}
                    {ru(
                      new Date(market.ends).toLocaleDateString("ru-RU", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                        timeZone: "Europe/Kyiv",
                      }),
                    )}
                    {ru(" ")}
                    <span>
                      {ru("· Volume ")}
                      {market.volumeKnown === false
                        ? "—"
                        : money(market.volume, 0)}
                    </span>
                  </p>
                  <div className="outcomes">
                    {market.outcomes.map((o) => (
                      <button
                        key={o.id}
                        className={outcome.id === o.id ? "active" : ""}
                        onClick={() => setOutcomeId(o.id)}
                      >
                        <span>{ru(o.name)}</span>
                        <strong>{ru(cents(o.price))}</strong>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="market-chart-head">
                  <div>
                    <strong>{ru(cents(outcome.price))}</strong>
                    <span
                      className={
                        outcome.price >= outcome.initialPrice
                          ? "positive"
                          : "negative"
                      }
                    >
                      {ru(outcome.name)}
                      {ru(" probability")}
                    </span>
                  </div>
                  <Tabs
                    values={["1H", "6H", "1D", "All"]}
                    value={period}
                    onChange={setPeriod}
                    label={ru("Market chart period")}
                    small
                  />
                </div>
                {data.length ? (
                  <Chart
                    data={data}
                    price
                    height={270}
                    viewKey={`${market.id}:${outcome.id}:${period}`}
                  />
                ) : (
                  <Empty
                    title="История котировок недоступна"
                    description="Polymarket не вернул исторические точки этого исхода. Текущая цена показана выше."
                  />
                )}
                <div className="market-metrics">
                  <DetailRow label={ru("Best bid")}>
                    {outcome.bids.length ? cents(outcome.bids[0].price) : "—"}
                  </DetailRow>
                  <DetailRow label={ru("Best ask")}>
                    {outcome.asks.length ? cents(outcome.asks[0].price) : "—"}
                  </DetailRow>
                  <DetailRow label={ru("Spread")}>
                    {outcome.asks.length && outcome.bids.length
                      ? cents(outcome.asks[0].price - outcome.bids[0].price)
                      : "—"}
                  </DetailRow>
                </div>
              </Panel>
              <Panel>
                <PanelHead
                  title={ru(tab)}
                  action={
                    <Tabs
                      values={["Order book", "Positions"]}
                      value={tab}
                      onChange={setTab}
                      label={ru("Market details")}
                      small
                    />
                  }
                />
                {tab === "Order book" ? (
                  !outcome.bids.length && !outcome.asks.length ? (
                    <Empty
                      title="Стакан недоступен"
                      description="Для этого исхода Polymarket не вернул активный стакан. "
                    />
                  ) : (
                    <div className="order-book">
                      <div
                        className="book-half"
                        tabIndex={0}
                        role="region"
                        aria-label="Заявки на продажу"
                      >
                        <div className="book-label">
                          <span>{ru("Price (USD)")}</span>
                          <span>{ru("Shares")}</span>
                          <span>{ru("Total")}</span>
                        </div>
                        {outcome.asks.map((l, i, ls) => (
                          <div
                            className="book-row ask"
                            key={l.price}
                            style={
                              {
                                "--depth": `${Math.min(100, l.quantity / 8)}%`,
                              } as React.CSSProperties
                            }
                          >
                            <span>{ru(cents(l.price))}</span>
                            <span>{ru(number(l.quantity))}</span>
                            <span>
                              {ru(
                                money(
                                  ls
                                    .slice(0, i + 1)
                                    .reduce(
                                      (n, x) => n + x.price * x.quantity,
                                      0,
                                    ),
                                ),
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div
                        className="book-half"
                        tabIndex={0}
                        role="region"
                        aria-label="Заявки на покупку"
                      >
                        <div className="book-label">
                          <span>{ru("Price (USD)")}</span>
                          <span>{ru("Shares")}</span>
                          <span>{ru("Total")}</span>
                        </div>
                        {outcome.bids.map((l, i, ls) => (
                          <div
                            className="book-row bid"
                            key={l.price}
                            style={
                              {
                                "--depth": `${Math.min(100, l.quantity / 8)}%`,
                              } as React.CSSProperties
                            }
                          >
                            <span>{ru(cents(l.price))}</span>
                            <span>{ru(number(l.quantity))}</span>
                            <span>
                              {ru(
                                money(
                                  ls
                                    .slice(0, i + 1)
                                    .reduce(
                                      (n, x) => n + x.price * x.quantity,
                                      0,
                                    ),
                                ),
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="book-footer">
                        <ArrowDownUp size={13} />
                        {ru(
                          " Shared liquidity across all wallets. Large orders can fill at multiple prices.",
                        )}
                      </div>
                    </div>
                  )
                ) : (
                  <div className="mini-positions">
                    {s.positions
                      .filter(
                        (p) => p.marketId === market.id && p.status === "Open",
                      )
                      .map((p) => (
                        <div className="detail-row" key={p.id}>
                          <span>
                            {ru(
                              s.wallets.find((w) => w.id === p.walletId)?.name,
                            )}{" "}
                            ·{ru(" ")}
                            {ru(
                              getOutcome(s, p.marketId, p.outcomeId).outcome
                                .name,
                            )}
                          </span>
                          <strong>
                            {ru(number(p.quantity))}
                            {ru(" shares")}
                          </strong>
                        </div>
                      ))}
                    {!s.positions.some(
                      (p) => p.marketId === market.id && p.status === "Open",
                    ) && (
                      <Empty
                        title={ru("No positions in this market")}
                        description={ru(
                          "Buy an outcome to open a demo position.",
                        )}
                      />
                    )}
                  </div>
                )}
              </Panel>
              <button
                className="copy-url text-link"
                onClick={() => {
                  setUrl(`https://polymarket.com/event/${market.slug}`);
                  navigator.clipboard?.writeText(
                    `https://polymarket.com/event/${market.slug}`,
                  );
                }}
              >
                {market.source === "polymarket"
                  ? "Копировать ссылку на рынок"
                  : ru("Copy demo market URL")}
                <ExternalLink size={13} />
              </button>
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
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        title="Удалить рынок?"
        description="Рынок будет убран из списка. Открытые позиции и история заявок сохранятся."
      >
        <p className="delete-market-name">
          {ru(s.markets.find((m) => m.id === deleteId)?.name ?? "")}
        </p>
        <div className="dialog-actions">
          <Button onClick={() => setDeleteId(null)}>Отмена</Button>
          <Button
            variant="danger"
            onClick={() => {
              if (deleteId) {
                try {
                  useWorkspace.getState().hideMarket(deleteId);
                  if (market.id === deleteId) {
                    const next = visibleMarkets.find((m) => m.id !== deleteId);
                    setMarketId(next?.id ?? "");
                    sessionStorage.setItem("pd-market", next?.id ?? "");
                  }
                  setDeleteId(null);
                } catch (error) {
                  setError((error as Error).message);
                }
              }
            }}
          >
            Удалить рынок
          </Button>
        </div>
      </Modal>
    </>
  );
}
