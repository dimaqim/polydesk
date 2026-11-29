"use client";
import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  RefreshCw,
  Wallet as WalletIcon,
} from "lucide-react";
import { formatUnits } from "viem";
import { useWorkspace } from "@/domain/store";
import {
  fundingNetworks,
  fundingNetwork,
  bridgeStatusLabel,
  type BridgePlan,
} from "@/domain/bridge";
import {
  Button,
  CheckBox,
  DetailRow,
  Empty,
  ErrorMessage,
  Field,
  Input,
  money,
  Panel,
  Select,
  shortAddress,
  SummaryCards,
} from "./ui";
import { CounterText } from "./counter-text";
import {
  bridgeAction,
  connectFundingSource,
  pendingBridgeHashes,
  sendBridgeDeposit,
} from "@/domain/bridge-wallet";
type Source = Awaited<ReturnType<typeof connectFundingSource>>;
export function FundingPage() {
  const wallets = useWorkspace((s) => s.data.wallets);
  const [chain, setChain] = useState(137);
  const [assets, setAssets] = useState<
    { chainId: number; minCheckoutUsd: number }[]
  >([]);
  const [source, setSource] = useState<Source | null>(null);
  const [direction, setDirection] = useState("Пополнение");
  const [selected, setSelected] = useState<string[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [plans, setPlans] = useState<BridgePlan[]>([]);
  const [history, setHistory] = useState<BridgePlan[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function load(signal?: AbortSignal) {
    const r = await fetch("/api/bridge", { cache: "no-store", signal });
    const b = await r.json();
    if (!r.ok) throw Error(b.error);
    setHistory(b.transfers);
  }
  useEffect(() => {
    const c = new AbortController();
    fetch("/api/bridge/assets", { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        const b = await r.json();
        if (r.ok) setAssets(b.assets);
      })
      .catch(() => {});
    return () => c.abort();
  }, []);
  useEffect(() => {
    const c = new AbortController();
    load(c.signal).catch((e) => {
      if (e.name !== "AbortError") setError(e.message);
    });
    return () => c.abort();
  }, []);
  useEffect(() => {
    const pending = history
      .filter((p) => p.status === "Submitted" || p.status === "SourceConfirmed")
      .slice(0, 3);
    if (!pending.length) return;
    let stopped = false,
      running = false;
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible" || running) return;
      running = true;
      const results = await Promise.allSettled(
        pending.map((p) => bridgeAction({ action: "refresh", id: p.id })),
      );
      running = false;
      if (stopped) return;
      const updates = results.flatMap((r) =>
        r.status === "fulfilled" ? [r.value.plan] : [],
      );
      if (!updates.length) return;
      const merge = (old: BridgePlan[]) =>
        old.map((p) => updates.find((u) => u.id === p.id) ?? p);
      setHistory(merge);
      setPlans(merge);
      if (updates.some((p) => p.status === "Completed"))
        void useWorkspace.getState().refreshBalances();
    }, 5000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [history]);
  const network = fundingNetwork(chain);
  const total = selected.reduce((n, id) => n + Number(amounts[id] || 0), 0);
  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(
        e instanceof Error && /[А-Яа-яЁё]/.test(e.message)
          ? e.message
          : "Операция не подтверждена. Проверьте MetaMask и подключение. Перед повторной отправкой обновите журнал.",
      );
    } finally {
      setBusy("");
    }
  }
  async function refreshPlan(p: BridgePlan) {
    const hash = p.transaction_hash ?? pendingBridgeHashes()[p.id];
    const result = await bridgeAction({
      action: hash ? "submitted" : "refresh",
      id: p.id,
      ...(hash ? { hash } : {}),
    });
    setPlans((old) =>
      old.map((item) => (item.id === p.id ? result.plan : item)),
    );
    await load();
    if (result.plan.status === "SourceConfirmed") {
      setNotice(
        "Перевод подтверждён в исходной сети. Доставка мостом занимает время. Баланс Polymarket обновляется только по фактическому зачислению.",
      );
      await useWorkspace.getState().refreshBalances();
    }
  }
  return (
    <>
      <SummaryCards
        items={[
          {
            label: "Main · USDC",
            value: source ? money(source.balance) : "—",
            badge: network.chain.name,
            detail: "Доступно в выбранной сети",
          },
          {
            label: "На торговых счетах",
            value:
              wallets.length && wallets.every((w) => w.balanceKnown)
                ? money(wallets.reduce((n, w) => n + w.cash, 0))
                : "—",
            badge: "pUSD · Polygon",
            detail: "Только подтверждённые балансы",
          },
          {
            label: "Счета к пополнению",
            value: String(selected.length),
            badge: "Выбрано",
            detail: "Отдельный маршрут для каждого счёта",
          },
          {
            label: "Сумма переводов",
            value: Number.isFinite(total) ? money(total) : "—",
            badge: "USDC",
            detail: "Комиссии моста — в расчёте ниже",
          },
        ]}
      />
      <div className="bridge-workspace">
        <Panel className="bridge-form">
          <h2>Перевод средств</h2>
          <div
            className="funding-direction"
            role="group"
            aria-label="Направление перевода"
          >
            {["Пополнение", "Вывод"].map((value) => (
              <button
                key={value}
                type="button"
                disabled={!!busy}
                aria-pressed={direction === value}
                className={direction === value ? "selected" : ""}
                onClick={() => {
                  setDirection(value);
                  setPlans([]);
                  setError("");
                }}
              >
                {value === "Пополнение" ? (
                  <ArrowDownLeft size={21} />
                ) : (
                  <ArrowUpRight size={21} />
                )}
                <span>
                  <strong>{value}</strong>
                  <small>
                    {value === "Пополнение"
                      ? "Main → торговые счета"
                      : "Торговые счета → Main"}
                  </small>
                </span>
                <span className="direction-radio" aria-hidden="true" />
              </button>
            ))}
          </div>
          {direction === "Пополнение" ? (
            <>
              <p className="muted">
                Main отправляет USDC напрямую на адрес моста каждого торгового
                счёта. На Polymarket поступает pUSD в Polygon. Переводить деньги
                через MetaMask Бобы, Стаса или Славика не требуется.
              </p>
              <Field label="Сеть USDC на Main">
                <Select
                  value={String(chain)}
                  disabled={!!busy}
                  onChange={(e) => {
                    setChain(Number(e.target.value));
                    setSource(null);
                    setPlans([]);
                  }}
                >
                  {fundingNetworks.map((n) => (
                    <option key={n.chain.id} value={n.chain.id}>
                      USDC · {n.chain.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Button
                variant="primary"
                disabled={!!busy}
                onClick={() =>
                  run("Подключаем Main…", async () => {
                    setSource(await connectFundingSource(chain));
                    setPlans([]);
                  })
                }
              >
                <WalletIcon size={17} />
                {source ? "Обновить Main" : "Подключить Main в MetaMask"}
              </Button>
              {source && (
                <>
                  <DetailRow label="Адрес Main">
                    <code>{shortAddress(source.address)}</code>
                  </DetailRow>
                  <DetailRow label="Доступно USDC">
                    <CounterText>{money(source.balance)}</CounterText>
                  </DetailRow>
                  <DetailRow label={`Комиссия сети · ${source.nativeSymbol}`}>
                    {Number(source.nativeBalance).toLocaleString("ru-RU", {
                      maximumFractionDigits: 6,
                    })}
                  </DetailRow>
                </>
              )}
              {assets.find((a) => a.chainId === chain) && (
                <p className="muted">
                  Минимум на каждый счёт в этой сети:{" "}
                  {money(
                    assets.find((a) => a.chainId === chain)!.minCheckoutUsd,
                  )}
                  . Поддержка и минимум проверяются ещё раз при расчёте.
                </p>
              )}
              <h3>Торговые счета и суммы</h3>
              {wallets.length ? (
                <div className="bridge-account-list">
                  {wallets
                    .filter((w) => w.enabled)
                    .map((w) => (
                      <div className="bridge-account-row" key={w.id}>
                        <CheckBox
                          checked={selected.includes(w.id)}
                          disabled={!!busy}
                          label={`Пополнить ${w.name}`}
                          onChange={() => {
                            setSelected((ids) =>
                              ids.includes(w.id)
                                ? ids.filter((id) => id !== w.id)
                                : [...ids, w.id],
                            );
                            setPlans([]);
                          }}
                        />
                        <span>
                          <strong>{w.name}</strong>
                          <small>{shortAddress(w.tradingWalletAddress)}</small>
                        </span>
                        <Field label="Сумма USDC">
                          <Input
                            disabled={!!busy}
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            aria-label={`Сумма для ${w.name}`}
                            value={amounts[w.id] ?? ""}
                            onChange={(e) => {
                              setAmounts((a) => ({
                                ...a,
                                [w.id]: e.target.value,
                              }));
                              setPlans([]);
                            }}
                            placeholder="50"
                          />
                        </Field>
                      </div>
                    ))}
                </div>
              ) : (
                <Empty
                  title="Добавьте торговые счета"
                  description="На странице «Кошельки» укажите торговый адрес Polymarket и подтвердите владельца."
                />
              )}
              <Button
                disabled={!!busy || !source || !selected.length}
                onClick={() =>
                  run("Проверяем маршруты и комиссии…", async () => {
                    if (
                      !source ||
                      source.chainId !== chain ||
                      !selected.length ||
                      !Number.isFinite(total) ||
                      total > source.balance
                    )
                      throw Error(
                        "Проверьте подключение Main и доступный баланс USDC.",
                      );
                    if (
                      selected.some(
                        (id) =>
                          !/^\d{1,9}(\.\d{1,6})?$/.test(amounts[id] ?? "") ||
                          Number(amounts[id]) <= 0,
                      )
                    )
                      throw Error(
                        "Введите положительную сумму для каждого выбранного счёта.",
                      );
                    const next: BridgePlan[] = [];
                    // Keep successful plans if a later recipient fails, and never send during preparation.
                    setPlans([]);
                    for (const id of selected) {
                      const { plan } = await bridgeAction({
                        action: "prepare",
                        id: crypto.randomUUID(),
                        walletId: id,
                        source: source.address,
                        chainId: chain,
                        amount: amounts[id],
                      });
                      next.push(plan);
                      setPlans([...next]);
                    }
                    await load();
                  })
                }
              >
                Рассчитать переводы
              </Button>
            </>
          ) : (
            <>
              <p>
                Вывод выполняется владельцем счёта на Polymarket. Так
                сохраняются ограничения списка разрешённых адресов и
                подтверждения безопасности аккаунта.
              </p>
              <p className="muted">
                Откройте нужный аккаунт, нажмите «Вывести», выберите сеть и
                адрес Main. Если включён Withdrawal Allowlist, сначала добавьте
                Main в разрешённые получатели. PolyDesk не обходит этот список.
              </p>
              <a
                className="button primary"
                href="https://polymarket.com/portfolio"
                target="_blank"
                rel="noopener noreferrer"
              >
                <ArrowUpRight size={17} />
                Открыть вывод на Polymarket
              </a>
            </>
          )}
          {busy && <p role="status">{busy}</p>}
          <ErrorMessage>{error}</ErrorMessage>
          {notice && <p role="status">{notice}</p>}
        </Panel>
        <Panel className="bridge-review">
          <h2>Маршрут и подтверждение</h2>
          {direction === "Пополнение" ? (
            <>
              <DetailRow label="Источник">
                Main · {network.chain.name}
              </DetailRow>
              <DetailRow label="Сумма списания USDC">
                <CounterText>{money(total)}</CounterText>
              </DetailRow>
              <p className="muted">
                Каждый перевод подтверждается отдельно в MetaMask. Комиссия сети
                оплачивается в {network.chain.nativeCurrency.symbol}. Сумма
                зачисления зависит от расчёта моста.
              </p>
              {plans.length ? (
                plans.map((p) => (
                  <div className="bridge-plan" key={p.id}>
                    <h3>
                      {wallets.find((w) => w.id === p.wallet_id)?.name ??
                        "Торговый счёт"}
                    </h3>
                    <DetailRow label="Отправляете USDC">
                      {formatUnits(BigInt(p.amount_base_units), 6)}
                    </DetailRow>
                    <DetailRow label="Ожидается pUSD">
                      {money(p.quote.estOutputUsd)}
                    </DetailRow>
                    <DetailRow label="Минимум по расчёту">
                      {money(p.quote.estFeeBreakdown.minReceived)}
                    </DetailRow>
                    <DetailRow label="Расходы моста ≈">
                      {money(p.quote.estFeeBreakdown.totalImpactUsd)}
                    </DetailRow>
                    <DetailRow label="Время ≈">
                      {Math.ceil(p.quote.estCheckoutTimeMs / 1000)} с
                    </DetailRow>
                    <span className="muted">
                      Адрес моста · {fundingNetwork(p.chain_id).chain.name}
                    </span>
                    <code>{p.bridge_address}</code>
                    <span className="muted">
                      Конечный торговый счёт · Polygon
                    </span>
                    <code>{p.trading_address}</code>
                    <p>{bridgeStatusLabel(p.status)}</p>
                    {p.status === "Prepared" && !pendingBridgeHashes()[p.id] ? (
                      <Button
                        variant="primary"
                        disabled={!!busy}
                        onClick={() =>
                          run("Подтвердите перевод в MetaMask…", async () => {
                            const r = await sendBridgeDeposit(p);
                            setPlans((old) =>
                              old.map((i) => (i.id === p.id ? r.plan : i)),
                            );
                            await load();
                          })
                        }
                      >
                        <ArrowDownLeft size={16} />
                        Отправить {formatUnits(
                          BigInt(p.amount_base_units),
                          6,
                        )}{" "}
                        USDC
                      </Button>
                    ) : (
                      <Button
                        disabled={!!busy}
                        onClick={() =>
                          run("Проверяем транзакцию…", () => refreshPlan(p))
                        }
                      >
                        Обновить статус
                      </Button>
                    )}
                  </div>
                ))
              ) : (
                <p className="muted">
                  Выберите счета и рассчитайте переводы. Адреса и комиссии
                  появятся здесь до отправки средств.
                </p>
              )}
            </>
          ) : (
            <>
              <h3>Polymarket → Main</h3>
              <p className="muted">
                Сверяйте токен и сеть получателя. Балансы торговых счетов в
                терминале обновляются по фактическим данным блокчейна.
              </p>
            </>
          )}
        </Panel>
      </div>
      <Panel className="bridge-history">
        <div className="wallet-setup-heading">
          <h2>Журнал пополнений</h2>
          <Button
            disabled={!!busy}
            onClick={() =>
              run("Обновляем журнал…", async () => {
                await load();
                for (const [id, hash] of Object.entries(
                  pendingBridgeHashes(),
                ).filter(([id]) => history.some((p) => p.id === id)))
                  await bridgeAction({ action: "submitted", id, hash });
                await load();
              })
            }
          >
            <RefreshCw size={16} />
            Обновить
          </Button>
        </div>
        {history.length ? (
          history.map((p) => (
            <div className="bridge-history-item" key={p.id}>
              <div>
                <strong>
                  {wallets.find((w) => w.id === p.wallet_id)?.name ?? "Счёт"} ·{" "}
                  {formatUnits(BigInt(p.amount_base_units), 6)} USDC
                </strong>
                <small>
                  {fundingNetwork(p.chain_id).chain.name} ·{" "}
                  {bridgeStatusLabel(p.status)}
                </small>
                {p.transaction_hash && (
                  <a
                    className="text-link"
                    href={`${fundingNetwork(p.chain_id).chain.blockExplorers.default.url}/tx/${p.transaction_hash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Транзакция <ExternalLink size={14} />
                  </a>
                )}
              </div>
              <Button
                disabled={!!busy}
                onClick={() => run("Проверяем перевод…", () => refreshPlan(p))}
              >
                Проверить
              </Button>
            </div>
          ))
        ) : (
          <Empty
            title="Пополнений пока нет"
            description="Расчёт маршрута не отправляет средства."
          />
        )}
      </Panel>
    </>
  );
}
