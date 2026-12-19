"use client";
import { TradeProgress } from "./trade-progress";
import { TradeActivity } from "./trade-activity";
import { ChoiceField, TradeChoices } from "./trade-choices";
import { TradeCatalog } from "./trade-catalog";
import { TradeAccess } from "./trade-access";
import { useTradeDraft } from "./use-trade-draft";
import { marketArtwork } from "@/domain/market-artwork";
import {
  eventKey,
  eventTitle,
  isRequestedMarket,
} from "@/domain/market-groups";
import { CounterText } from "./counter-text";
import { round, uid } from "@/domain/utils";
import { available, execute, findMarket, portfolio } from "@/domain/engine";
import { parseMarketUrl } from "@/domain/market-url";
import { useWorkspace } from "@/domain/store";
import type {
  Market,
  Order,
  OrderRequest,
  OrderType,
  TIF,
} from "@/domain/types";
import { orderTypeName, ru } from "@/lib/locale";
import { ArrowUpRight, Link2, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Badge,
  Button,
  cents,
  DetailRow,
  Empty,
  ErrorMessage,
  Field,
  Input,
  InfoTip,
  MarketMark,
  Modal,
  money,
  number,
  Panel,
  PanelHead,
  Select,
  Status,
} from "./ui";
import { useMobile } from "./use-mobile";
import { useMarketStream } from "./use-market-stream";
import { WalletSelector } from "./wallet-selector";
import { QueueLaunch, OrderQueuePanel } from "./order-queue";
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
  const [draft, updateDraft] = useTradeDraft(marketId);
  const ownOutcome = draft.outcomeId ?? market.outcomes[0].id;
  const setOwnOutcome = (outcomeId: string) => updateDraft({ outcomeId });
  const selectedOutcome =
    outcomeId ??
    (market.outcomes.some((o) => o.id === ownOutcome)
      ? ownOutcome
      : market.outcomes[0].id);
  const outcome = market.outcomes.find((o) => o.id === selectedOutcome)!;
  const side = draft.side ?? "Buy";
  const type = draft.type ?? s.settings.defaultOrderType;
  const amount = draft.amount ?? "0";
  const allocation = draft.allocation ?? "Per wallet";
  const custom = draft.custom ?? {};
  const limit = draft.limit ?? "0";
  const tif = draft.tif ?? (type === "Market" ? "FAK" : "GTC");
  const maxPrice = draft.maxPrice ?? (side === "Buy" ? ".99" : ".01");
  const slippage = draft.slippage ?? String(s.settings.slippage);
  const expires = draft.expires ?? "";
  const submissionMode = draft.submissionMode ?? "parallel";
  const setLimit = (limit: string) => updateDraft({ limit });
  const sequential =
    submissionMode === "sequential" &&
    side === "Buy" &&
    type === "Limit" &&
    tif === "GTC";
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
  const selected = ids.flatMap((id) => {
    const w = s.wallets.find((w) => w.id === id && !w.archived);
    return w ? [w] : [];
  });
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
  const fundsKnown =
    selected.length > 0 && selected.every((wallet) => wallet.balanceKnown);
  const sharesAvailable = Math.max(
    0,
    s.positions
      .filter(
        (position) =>
          ids.includes(position.walletId) &&
          position.marketId === marketId &&
          position.outcomeId === selectedOutcome &&
          position.status === "Open",
      )
      .reduce((sum, position) => sum + position.quantity, 0) -
      s.orders
        .filter(
          (order) =>
            ids.includes(order.walletId) &&
            order.marketId === marketId &&
            order.outcomeId === selectedOutcome &&
            order.side === "Sell" &&
            order.active,
        )
        .reduce((sum, order) => sum + order.remaining, 0),
  );
  const budgetKnown =
    selected.length > 0 && Number.isFinite(budget) && budget > 0;
  const estimateKnown = budgetKnown && Number.isFinite(price) && price > 0;
  const insufficient = allocations.filter(
    (a) => side === "Buy" && a.amount > available(s, a.walletId),
  );
  function changeType(v: OrderType) {
    updateDraft({ type: v, tif: v === "Market" ? "FAK" : "GTC" });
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
        limitPrice:
          type === "Limit"
            ? Number(limit)
            : Math.min(0.99, Math.max(0.01, best)),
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
  const submitting = useRef(false);
  async function confirm() {
    if (!preview || submitting.current) return;
    submitting.current = true;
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
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Panel className={`composer ${compact ? "quick-composer" : ""}`}>
        <PanelHead title={ru(compact ? "Quick trade" : "Place an order")} />
        <div className="composer-pinned">
          {compact && (
            <Select
              aria-label="Рынок"
              value={marketId}
              onChange={(e) => onMarket?.(e.target.value)}
            >
              {s.markets.map((m) => (
                <option value={m.id} key={m.id}>
                  {ru(m.shortName)}
                </option>
              ))}
            </Select>
          )}
          <div className="composer-mode-row">
            <TradeChoices
              label="Направление сделки"
              value={side}
              tone={side === "Buy" ? "buy" : "sell"}
              options={[
                { value: "Buy", label: "Покупка" },
                { value: "Sell", label: "Продажа" },
              ]}
              onChange={(side) =>
                updateDraft({
                  side,
                  maxPrice: side === "Buy" ? ".99" : ".01",
                  allocation:
                    side === "Sell" && allocation === "% available"
                      ? "Per wallet"
                      : allocation,
                })
              }
            />
            <TradeChoices
              label="Тип заявки"
              value={type}
              onChange={changeType}
              options={[
                { value: "Market", label: "Рыночная" },
                { value: "Limit", label: "Лимитная" },
              ]}
            />
          </div>
          <TradeChoices
            label="Исход"
            value={selectedOutcome}
            options={market.outcomes.map((option) => ({
              value: option.id,
              label: (
                <>
                  <span>{ru(option.name)}</span>
                  <strong>{cents(option.price)}</strong>
                </>
              ),
            }))}
            onChange={(id) => {
              setOwnOutcome(id);
              onOutcome?.(id);
            }}
          />
          <div className="two-fields composer-price-amount">
            {type === "Limit" ? (
              <Field label="Лимитная цена · USD">
                <Input
                  aria-label={ru("Limit price")}
                  type="number"
                  inputMode="decimal"
                  min="0.0001"
                  max="0.9999"
                  step="any"
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                />
              </Field>
            ) : (
              <div className="field market-reference-price">
                <span>Цена в стакане</span>
                <strong>{best > 0 ? cents(best) : "—"}</strong>
              </div>
            )}
            <Field
              label={
                allocation === "% available"
                  ? "От доступного · %"
                  : allocation === "Custom"
                    ? side === "Buy"
                      ? "Всего · pUSD"
                      : "Всего долей"
                    : side === "Buy"
                      ? "Сумма · pUSD"
                      : "Количество долей"
              }
            >
              <Input
                aria-label={ru("Trade amount")}
                type="number"
                inputMode="decimal"
                min="0"
                max={allocation === "% available" ? 100 : undefined}
                step="any"
                value={
                  allocation === "Custom"
                    ? round(
                        allocations.reduce((total, a) => total + a.amount, 0),
                      )
                    : amount
                }
                disabled={allocation === "Custom"}
                onChange={(e) => updateDraft({ amount: e.target.value })}
              />
            </Field>
          </div>
        </div>
        <div className="composer-body">
          <WalletSelector
            ordered={sequential}
            ids={ids}
            onChange={act.select}
            compact
            allocation={{
              unit: side === "Buy" ? "pUSD" : "доли",
              values: Object.fromEntries(
                s.wallets.map((w) => [
                  w.id,
                  allocation === "Custom"
                    ? (custom[w.id] ?? "0")
                    : (allocations
                        .find((a) => a.walletId === w.id)
                        ?.amount.toString() ?? "0"),
                ]),
              ),
              onChange: (id, value) =>
                updateDraft({
                  custom: {
                    ...custom,
                    ...Object.fromEntries(
                      allocations.map((a) => [a.walletId, String(a.amount)]),
                    ),
                    [id]: value,
                  },
                  allocation: "Custom",
                }),
            }}
          />
          <TradeAccess wallets={selected} />
          <section className="execution-settings" aria-label="Параметры заявки">
            <div className="two-fields">
              <ChoiceField
                label={type === "Market" ? "Как исполнить" : "Срок действия"}
              >
                <TradeChoices
                  label="Срок действия"
                  value={tif}
                  onChange={(tif) => updateDraft({ tif })}
                  options={(type === "Market"
                    ? (["FAK", "FOK"] as TIF[])
                    : (["GTC", "GTD"] as TIF[])
                  ).map((value) => ({
                    value,
                    label:
                      value === "FAK"
                        ? "Частично"
                        : value === "FOK"
                          ? "Целиком"
                          : value === "GTC"
                            ? "До отмены"
                            : "До даты",
                  }))}
                />
              </ChoiceField>
              <ChoiceField label="Распределение">
                <TradeChoices
                  label="Распределение"
                  value={allocation}
                  onChange={(value) =>
                    updateDraft({
                      allocation: value as typeof allocation,
                      ...(value === "Custom"
                        ? {
                            custom: Object.fromEntries(
                              allocations.map((a) => [
                                a.walletId,
                                String(a.amount),
                              ]),
                            ),
                          }
                        : {}),
                    })
                  }
                  options={(side === "Buy"
                    ? ["Per wallet", "Total budget", "% available", "Custom"]
                    : ["Per wallet", "Total budget", "Custom"]
                  ).map((value) => ({
                    value,
                    label:
                      value === "Per wallet"
                        ? "На счёт"
                        : value === "Total budget"
                          ? side === "Sell"
                            ? "Всего долей"
                            : "Общий"
                          : value === "% available"
                            ? "% баланса"
                            : "Вручную",
                  }))}
                />
              </ChoiceField>
            </div>
            <div className="settings-help-row">
              <InfoTip label="Срок и распределение">
                «До отмены» — до исполнения или отмены, «До даты» — до
                указанного времени. «Частично» исполнит доступную часть,
                «Целиком» — только весь объём. «На кошелёк» повторяет сумму для
                каждого; общий бюджет делится поровну; процент считается от
                свободного баланса; вручную — суммы в строках счетов. Предел
                цены задаётся за одну долю. Допуск 2% при цене 0,50 USD
                разрешает купить не дороже 0,51 USD или продать не дешевле 0,49
                USD. Дополнительно действует ваш предел; итог округляется к шагу
                рынка в защитную сторону.
              </InfoTip>
            </div>
            {tif === "GTD" && (
              <Field label="Срок · местное время">
                <Input
                  aria-label={ru("Order expiration")}
                  type="datetime-local"
                  value={expires}
                  onChange={(e) => updateDraft({ expires: e.target.value })}
                />
              </Field>
            )}
            {side === "Buy" && type === "Limit" && tif === "GTC" && (
              <ChoiceField
                label="Когда ставить на аккаунтах"
                className="submission-choice"
              >
                <TradeChoices
                  label="Порядок отправки заявок"
                  value={submissionMode}
                  onChange={(submissionMode) => updateDraft({ submissionMode })}
                  options={[
                    { value: "parallel", label: "Все сразу" },
                    { value: "sequential", label: "По очереди" },
                  ]}
                />
              </ChoiceField>
            )}
            {type === "Market" && (
              <div className="two-fields">
                <Field
                  label={
                    side === "Buy"
                      ? "Не дороже · USD за долю"
                      : "Не дешевле · USD за долю"
                  }
                >
                  <Input
                    aria-label={ru("Worst allowed price")}
                    type="number"
                    min=".0001"
                    max=".9999"
                    step="any"
                    value={maxPrice}
                    onChange={(e) => updateDraft({ maxPrice: e.target.value })}
                  />
                </Field>
                <Field label="Допуск цены · %">
                  <Input
                    aria-label={ru("Max slippage")}
                    type="number"
                    min="0"
                    max="100"
                    value={slippage}
                    onChange={(e) => updateDraft({ slippage: e.target.value })}
                  />
                </Field>
              </div>
            )}
          </section>
          {!sequential && (
            <section className="trade-calculation" aria-label="Расчёт заявки">
              <div className="trade-calculation-heading">
                <strong>Расчёт заявки</strong>
                <InfoTip label="О расчёте заявки">
                  Это оценка по текущему стакану. Доли, выручка и комиссия
                  зависят от ликвидности и фактического исполнения Polymarket.
                </InfoTip>
              </div>
              <dl className="trade-estimate">
                <div className="trade-metric">
                  <dt>
                    {side === "Buy" ? "Доступный остаток" : "Доступно долей"}
                  </dt>
                  <dd>
                    <CounterText>
                      {fundsKnown
                        ? side === "Buy"
                          ? money(funds)
                          : number(sharesAvailable)
                        : "—"}
                    </CounterText>
                  </dd>
                </div>
                <div className="trade-metric emphasized">
                  <dt>{side === "Buy" ? "Общий бюджет" : "Всего долей"}</dt>
                  <dd>
                    <CounterText>
                      {budgetKnown
                        ? side === "Buy"
                          ? money(budget)
                          : number(budget)
                        : "—"}
                    </CounterText>
                  </dd>
                </div>
                <div className="trade-metric">
                  <dt>
                    {side === "Buy" ? "Ожидаемые доли" : "Ожидаемая выручка"}
                  </dt>
                  <dd>
                    <CounterText>
                      {estimateKnown
                        ? `≈ ${side === "Buy" ? number(quantity) : money(budget * price)}`
                        : "—"}
                    </CounterText>
                  </dd>
                </div>
                <div className="trade-metric">
                  <dt>Комиссия Polymarket</dt>
                  <dd className="trade-metric-pending">По сделке</dd>
                </div>
              </dl>
            </section>
          )}
          {insufficient.length > 0 && (
            <div className="inline-warning">
              Недостаточно средств на кошельках:{" "}
              <CounterText>{insufficient.length}</CounterText>. Проверьте
              отдельные результаты.
            </div>
          )}
          <ErrorMessage>{ru(error)}</ErrorMessage>
        </div>
        <div className="composer-submit">
          {sequential ? (
            <QueueLaunch
              marketId={marketId}
              outcomeId={selectedOutcome}
              price={limit}
              allocations={allocations}
              unavailable={
                market.status === "Closed"
                  ? "Рынок закрыт"
                  : market.acceptingOrders === false
                    ? "Приём заявок приостановлен"
                    : undefined
              }
            />
          ) : (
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
          )}
        </div>
      </Panel>
      <Modal
        open={!!preview}
        onClose={() => {
          if (!busy) setPreview(null);
        }}
        title={ru("Order preview")}
        description={
          busy
            ? "Показываем этап отправки. Не закрывайте окно до получения ответа."
            : "Заявки ещё не отправлены. Проверьте цену и сумму."
        }
        wide
      >
        <CounterText>
          {preview && (
            <>
              <div className="preview-market">
                <MarketMark
                  symbol={market.symbol}
                  image={marketArtwork(market.icon)}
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
                      <Badge
                        tone={o.status === "Rejected" ? "warning" : "neutral"}
                      >
                        {o.status === "Rejected"
                          ? "Проверьте параметры"
                          : "Ещё не отправлена"}
                      </Badge>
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
              <InfoTip label="Параметры исполнения">
                {ru(
                  "Wallets execute independently in selection order against shared demo liquidity. Fee, price and risk constraints are applied separately.",
                )}
              </InfoTip>
              <ErrorMessage>{ru(error)}</ErrorMessage>
              <div className="dialog-actions">
                {busy && <TradeProgress requestId={preview.request.id} />}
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
                  {receipts.some(
                    (r) =>
                      r.orderId && !results.some((o) => o.id === r.orderId),
                  ) && <span> · статус обновляется</span>}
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
                        ? `${receipt.error ?? "Принято Polymarket. Ожидаем подтверждение исполнения."} ${receipt.orderId}`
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
  const feed = useMarketStream(market);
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
                        ? "Цены обновляются"
                        : "Обновляем цены…"}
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
