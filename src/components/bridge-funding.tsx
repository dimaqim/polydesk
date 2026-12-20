"use client";
import {
  bridgeStatusLabel,
  bridgeNeedsVerification,
  fundingNetwork,
  fundingNetworks,
  splitFundingAmount,
  type BridgePlan,
} from "@/domain/bridge";
import {
  bridgeAction,
  connectFundingSource,
  pendingBridgeHashes,
  pendingRelayerIds,
  readFundingSource,
  sendBridgeDeposit,
  sendBridgeWithdrawal,
  sendDepositBatch,
  sendWithdrawalBatch,
} from "@/domain/bridge-wallet";
import { chooseWalletAccount, walletError } from "@/domain/injected-wallet";
import type { Wallet } from "@/domain/types";
import {
  relayerOwners,
  subscribeWalletSessions,
  walletSessionsVersion,
} from "@/domain/wallet-sessions";
import { WithdrawalAccess } from "./withdrawal-access";
import { useWorkspace } from "@/domain/store";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  Wallet as WalletIcon,
} from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type SetStateAction,
} from "react";
import { formatUnits, zeroAddress } from "viem";
import { BridgeHistory } from "./bridge-history";
import { CounterText } from "./counter-text";
import { ProviderBrand } from "./provider-brand";
import { PhoneWalletConnection } from "./phone-wallet-connection";
import { SegmentedControl } from "./segmented-control";
import {
  Button,
  CheckBox,
  DetailRow,
  Empty,
  ErrorMessage,
  Field,
  InfoTip,
  Input,
  money,
  Panel,
  Select,
  shortAddress,
  SummaryCards,
} from "./ui";
import { useTradeDraft } from "./use-trade-draft";
type Source = Awaited<ReturnType<typeof connectFundingSource>>;
export function FundingPage() {
  useSyncExternalStore(subscribeWalletSessions, walletSessionsVersion, () => 0);
  const [accessWallet, setAccessWallet] = useState<Wallet | null>(null);
  const allWallets = useWorkspace((s) => s.data.wallets);
  const wallets = allWallets.filter((w) => !w.archived);
  const savedMain = useWorkspace((s) => s.data.settings.fundingSource);
  const [mainAddress, setMainAddress] = useState(savedMain?.address ?? "");
  const [chain, setChain] = useState(savedMain?.chainId ?? 137);
  const [token, setToken] = useState<string>(
    savedMain?.token ?? fundingNetwork(137).token,
  );
  const [restoringMain, setRestoringMain] = useState(false);
  const [networkChosen, setNetworkChosen] = useState(!!savedMain);
  const [assets, setAssets] = useState<
    { chainId: number; token: string; minCheckoutUsd: number }[]
  >([]);
  const [source, setSource] = useState<Source | null>(null);
  const [sourceAccounts, setSourceAccounts] = useState<string[]>([]);
  const [draft, updateDraft] = useTradeDraft("funding");
  const direction = draft.fundingDirection ?? "Пополнение";
  const selected = (draft.walletIds ?? []).filter((id) =>
    wallets.some((wallet) => wallet.id === id),
  );
  const budget = draft.amount ?? "0";
  const amounts = draft.custom ?? {};
  const setDirection = (value: string) =>
    updateDraft({ fundingDirection: value as "Пополнение" | "Вывод" });
  const setSelected = (value: SetStateAction<string[]>) =>
    updateDraft({
      walletIds: typeof value === "function" ? value(selected) : value,
    });
  const setBudget = (amount: string) => updateDraft({ amount });
  const setAmounts = (value: SetStateAction<Record<string, string>>) =>
    updateDraft({
      custom: typeof value === "function" ? value(amounts) : value,
    });
  const [recovery, setRecovery] = useState<Record<string, string>>({});
  const [plans, setPlans] = useState<BridgePlan[]>([]);
  const [history, setHistory] = useState<BridgePlan[]>([]);
  const verificationOffset = useRef(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [sourceError, setSourceError] = useState("");
  const [notice, setNotice] = useState("");
  function rememberMain(fresh: Source) {
    setSource(fresh);
    setMainAddress(fresh.address);
    const next = {
      address: fresh.address,
      chainId: fresh.chainId,
      token: fresh.token,
    };
    const old = useWorkspace.getState().data.settings.fundingSource;
    if (
      !old ||
      old.address.toLowerCase() !== next.address.toLowerCase() ||
      old.chainId !== next.chainId ||
      old.token.toLowerCase() !== next.token.toLowerCase()
    )
      useWorkspace.getState().settings({ fundingSource: next });
  }
  useEffect(() => {
    if (!mainAddress) return;
    const controller = new AbortController();
    setSource(null);
    setRestoringMain(true);
    setSourceError("");
    readFundingSource(mainAddress, chain, token, controller.signal)
      .then((fresh) => {
        if (!controller.signal.aborted) rememberMain(fresh);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setSourceError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRestoringMain(false);
      });
    return () => controller.abort();
  }, [mainAddress, chain, token]);
  useEffect(() => {
    if (mainAddress) return;
    const previous = history.find(
      (plan) => !plan.direction || plan.direction === "Deposit",
    );
    if (previous) {
      if (
        !networkChosen &&
        fundingNetworks.some(
          (network) =>
            network.chain.id === previous.chain_id &&
            network.token.toLowerCase() ===
              previous.token_address.toLowerCase(),
        )
      ) {
        setChain(previous.chain_id);
        setToken(previous.token_address);
      }
      setMainAddress(previous.source_address);
    }
  }, [history, mainAddress, networkChosen]);
  async function load(signal?: AbortSignal) {
    const r = await fetch("/api/bridge", { cache: "no-store", signal });
    const b = await r.json();
    if (!r.ok) throw Error(b.error);
    setHistory(b.transfers);
    setPlans((old) =>
      old.map((p) => b.transfers.find((t: BridgePlan) => t.id === p.id) ?? p),
    );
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
    let running = false;
    const refreshHistory = async (initial = false) => {
      if (running || (!initial && document.visibilityState !== "visible"))
        return;
      running = true;
      try {
        await load(c.signal);
      } catch (error) {
        if (initial && !c.signal.aborted) setError((error as Error).message);
      } finally {
        running = false;
      }
    };
    void refreshHistory(true);
    const timer = setInterval(() => void refreshHistory(), 15000);
    const foreground = () => void refreshHistory();
    document.addEventListener("visibilitychange", foreground);
    return () => {
      c.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, []);
  useEffect(() => {
    const pending = history.filter(bridgeNeedsVerification);
    if (!pending.length) return;
    let stopped = false,
      running = false;
    const verify = async () => {
      if (document.visibilityState !== "visible" || running) return;
      running = true;
      const batch = Array.from(
        { length: Math.min(3, pending.length) },
        (_, index) =>
          pending[(verificationOffset.current + index) % pending.length],
      );
      verificationOffset.current =
        (verificationOffset.current + batch.length) % pending.length;
      const results = await Promise.allSettled(
        batch.map((p) => bridgeAction({ action: "refresh", id: p.id })),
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
      if (
        updates.some(
          (p) =>
            ["Completed", "BridgeCompleted"].includes(p.status) &&
            history.find((old) => old.id === p.id)?.status !== p.status,
        )
      ) {
        void useWorkspace.getState().refreshBalances();
        if (source)
          void readFundingSource(source.address, source.chainId, source.token)
            .then((fresh) =>
              setSource((current) =>
                current?.address === fresh.address &&
                current.chainId === fresh.chainId &&
                current.token === fresh.token
                  ? fresh
                  : current,
              ),
            )
            .catch(() => {});
      }
    };
    const timer = setInterval(verify, 5000);
    const foreground = () => {
      if (document.visibilityState === "visible") void verify();
    };
    document.addEventListener("visibilitychange", foreground);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [history, source]);
  const withdrawal = direction === "Вывод";
  const eligible = wallets.filter(
    (w) =>
      w.enabled &&
      w.walletType === "injected" &&
      w.signerAddress &&
      w.signerAddress.toLowerCase() !== w.tradingWalletAddress.toLowerCase(),
  );
  const withdrawalAccounts = withdrawal
    ? eligible.filter((w) => selected.includes(w.id))
    : [];
  const needsOwner = (wallet: Wallet) =>
    !relayerOwners.has(wallet.tradingWalletAddress.toLowerCase());
  const missingOwners = withdrawalAccounts.filter(needsOwner);
  const network = fundingNetwork(chain, token);
  const supportedAsset = assets.find(
    (a) => a.chainId === chain && a.token.toLowerCase() === token.toLowerCase(),
  );
  const total = selected.reduce((n, id) => n + Number(amounts[id] || 0), 0);
  const amountIssue = (id: string) => {
    const amount = amounts[id] ?? "";
    if (!/^\d{1,9}(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0)
      return "Введите положительную сумму";
    if (supportedAsset && Number(amount) < supportedAsset.minCheckoutUsd)
      return `Минимум ${money(supportedAsset.minCheckoutUsd)} на счёт`;
    return "";
  };
  const calculationIssue = !eligible.length
    ? "Добавьте аккаунт Polymarket и подтвердите его владельца в кошельках."
    : !source
      ? "Выберите Main в MetaMask и дождитесь проверки баланса в выбранной сети."
      : !selected.length
        ? "Выберите хотя бы один счёт."
        : selected.some((id) => !eligible.some((w) => w.id === id))
          ? "Выберите счета с подтверждённым владельцем."
          : selected.some((id) => amountIssue(id))
            ? "Проверьте суммы у выбранных счетов."
            : !Number.isFinite(total)
              ? "Проверьте суммы переводов."
              : !withdrawal && total > source.balance
                ? `Недостаточно ${network.symbol} на Main. Доступно ${money(source.balance)}.`
                : "";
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
          : walletError(e),
      );
    } finally {
      setBusy("");
    }
  }
  async function refreshPlan(p: BridgePlan) {
    const hash = p.transaction_hash ?? pendingBridgeHashes()[p.id];
    const relay = p.relayer_id ?? pendingRelayerIds()[p.id];
    const result = await bridgeAction({
      action: hash || relay ? "submitted" : "refresh",
      id: p.id,
      ...(hash ? { hash } : {}),
      ...(relay ? { relayerId: relay } : {}),
    });
    setPlans((old) =>
      old.map((item) => (item.id === p.id ? result.plan : item)),
    );
    await load();
    if (
      ["SourceConfirmed", "BridgeCompleted", "Completed"].includes(
        result.plan.status,
      )
    ) {
      setNotice(
        result.plan.status === "Completed"
          ? "Зачисление подтверждено в сети."
          : result.plan.status === "BridgeCompleted"
            ? "Мост подтвердил перевод. Проверяем зачисление в конечной сети; баланс обновится по подтверждённым данным."
            : "Отправка подтверждена в исходной сети. Статус доставки обновляется автоматически.",
      );
      await useWorkspace.getState().refreshBalances();
      if (source) {
        const fresh = await readFundingSource(
          source.address,
          source.chainId,
          source.token,
        ).catch(() => null);
        if (fresh) setSource(fresh);
      }
    }
  }
  return (
    <>
      <SummaryCards
        items={[
          {
            label: `Main (${network.symbol})`,
            visual: "wallets",
            value: source ? money(source.balance) : "—",
            badge: network.chain.name,
          },
          {
            label: "На Polymarket",
            visual: "capital",
            value:
              wallets.length && wallets.every((w) => w.balanceKnown)
                ? money(wallets.reduce((n, w) => n + w.cash, 0))
                : "—",
            badge: "pUSD (Polygon)",
          },
          {
            label: withdrawal ? "Счета к выводу" : "Счета к пополнению",
            visual: "wallets",
            value: String(selected.length),
            badge: "Выбрано",
          },
          {
            label: "Сумма переводов",
            visual: "route",
            value: Number.isFinite(total) ? money(total) : "—",
            badge: withdrawal ? "pUSD" : network.symbol,
          },
        ]}
      />
      <div className="bridge-workspace">
        <Panel className="bridge-form bridge-source">
          <div className="compact-section-heading">
            <h2>
              {withdrawal ? "Получатель: " : "Источник: "}
              <ProviderBrand provider="metamask" />
              <span>Main</span>
            </h2>
            <InfoTip label="Как работает перевод">
              {withdrawal
                ? "Вывод подтверждается владельцем аккаунта Polymarket. На Main поступает USDC в выбранной сети. Торговый ключ не разрешает вывод."
                : `Main отправляет USDC или USDC.e через мост. На аккаунт Polymarket поступает pUSD в Polygon. Для комиссии нужен ${network.chain.nativeCurrency.symbol} в выбранной сети. Балансы USDC и USDC.e учитываются отдельно.`}
            </InfoTip>
          </div>
          <SegmentedControl
            className="funding-direction trade-choices"
            label="Направление перевода"
            value={direction}
            disabled={!!busy}
            options={["Пополнение", "Вывод"].map((value) => ({
              value,
              label: (
                <>
                  {value === "Пополнение" ? (
                    <ArrowDownLeft size={14} aria-hidden="true" />
                  ) : (
                    <ArrowUpRight size={14} aria-hidden="true" />
                  )}
                  {value}
                </>
              ),
            }))}
            onChange={(value) => {
              setDirection(value);
              if (value === "Вывод" && network.symbol !== "USDC") {
                setToken(fundingNetwork(chain).token);
                setSource(null);
              }
              setPlans([]);
              setError("");
            }}
          />
          <>
            <PhoneWalletConnection
              chainId={chain}
              expectedAddress={
                withdrawal ? undefined : mainAddress || undefined
              }
              disabled={!!busy || restoringMain}
              onConnected={async (accounts) => {
                const workspace = useWorkspace.getState().workspaceId;
                await run("Проверяем Main…", async () => {
                  if (withdrawal) return;
                  const fresh = await readFundingSource(
                    mainAddress || accounts[0],
                    chain,
                    token,
                  );
                  if (useWorkspace.getState().workspaceId !== workspace) return;
                  setSourceAccounts(accounts);
                  rememberMain(fresh);
                  setPlans([]);
                });
              }}
            />
            <Field
              label={
                withdrawal
                  ? "Сеть получения USDC на Main"
                  : "Токен и сеть на Main"
              }
            >
              <Select
                value={`${chain}:${token}`}
                disabled={!!busy}
                onChange={(e) => {
                  const [nextChain, nextToken] = e.target.value.split(":");
                  setNetworkChosen(true);
                  setChain(Number(nextChain));
                  setToken(nextToken);
                  setSource(null);
                  setPlans([]);
                }}
              >
                {fundingNetworks
                  .filter((n) => !withdrawal || n.symbol === "USDC")
                  .map((n) => (
                    <option
                      key={`${n.chain.id}:${n.token}`}
                      value={`${n.chain.id}:${n.token}`}
                    >
                      {n.symbol} ({n.chain.name})
                    </option>
                  ))}
              </Select>
            </Field>
            <Button
              disabled={!!busy || restoringMain}
              onClick={() =>
                run("Подключаем Main…", async () => {
                  if (source || mainAddress)
                    rememberMain(
                      await readFundingSource(
                        source?.address ?? mainAddress,
                        chain,
                        token,
                      ),
                    );
                  else {
                    const chosen = await chooseWalletAccount();
                    setSourceAccounts(
                      await chosen.provider.request({ method: "eth_accounts" }),
                    );
                    rememberMain(
                      await readFundingSource(chosen.account, chain, token),
                    );
                  }
                  setPlans([]);
                })
              }
            >
              <WalletIcon size={17} />
              {restoringMain
                ? "Обновляем баланс Main…"
                : mainAddress
                  ? "Обновить баланс Main"
                  : "Выбрать Main в MetaMask"}
            </Button>
            {mainAddress && (
              <div className="funding-main-note">
                <code>{shortAddress(mainAddress)}</code>
                <span>{network.symbol}</span>
                <span>{network.chain.name}</span>
                <InfoTip label="О балансе Main">
                  Баланс относится только к выбранному токену и сети. Отправку
                  отдельно подтверждает владелец.
                </InfoTip>
              </div>
            )}
            {source && sourceAccounts.length > 1 && (
              <Field label="Адрес Main в MetaMask">
                <Select
                  aria-label="Адрес Main в MetaMask"
                  value={source.address}
                  disabled={!!busy}
                  onChange={(event) =>
                    void run("Проверяем выбранный Main…", async () => {
                      rememberMain(
                        await readFundingSource(
                          event.target.value,
                          chain,
                          token,
                        ),
                      );
                      setPlans([]);
                    })
                  }
                >
                  {sourceAccounts.map((address) => (
                    <option key={address} value={address}>
                      {address}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {(source || mainAddress) && (
              <Button
                disabled={!!busy}
                onClick={() =>
                  void run("Выберите Main в MetaMask…", async () => {
                    const chosen = await chooseWalletAccount();
                    setSourceAccounts(
                      await chosen.provider.request({ method: "eth_accounts" }),
                    );
                    rememberMain(
                      await readFundingSource(chosen.account, chain, token),
                    );
                    setPlans([]);
                  })
                }
              >
                Выбрать другой Main
              </Button>
            )}
            {source && (
              <>
                <DetailRow label="Адрес Main">
                  <code>{shortAddress(source.address)}</code>
                </DetailRow>
                <DetailRow label={`Доступно ${network.symbol}`}>
                  <CounterText>{money(source.balance)}</CounterText>
                </DetailRow>
                <DetailRow label={`Комиссия сети (${source.nativeSymbol})`}>
                  {Number(source.nativeBalance).toLocaleString("ru-RU", {
                    maximumFractionDigits: 6,
                  })}
                </DetailRow>
              </>
            )}
          </>
          <ErrorMessage>{sourceError}</ErrorMessage>
        </Panel>
        <Panel className="bridge-form bridge-recipients">
          <>
            <div className="compact-section-heading">
              <h2>
                {withdrawal ? "Источники: " : "Получатели: "}
                <ProviderBrand provider="polymarket" />
              </h2>
              {supportedAsset && (
                <span className="funding-minimum">
                  От {money(supportedAsset.minCheckoutUsd)} на счёт
                </span>
              )}
            </div>

            <Button
              disabled={!!busy || !eligible.length}
              onClick={() => {
                setSelected(eligible.map((w) => w.id));
                setPlans([]);
              }}
            >
              Выбрать все аккаунты
            </Button>
            <div className="bridge-distribution">
              <Field
                label={
                  withdrawal
                    ? "Общая сумма вывода pUSD"
                    : `Общая сумма пополнения ${network.symbol}`
                }
              >
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  disabled={!!busy}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="0"
                />
              </Field>
              <Button
                disabled={!!busy || !selected.length || !budget}
                onClick={() => {
                  try {
                    const amounts = splitFundingAmount(budget, selected.length);
                    setAmounts((old) => ({
                      ...old,
                      ...Object.fromEntries(
                        selected.map((id, i) => [id, amounts[i]]),
                      ),
                    }));
                    setPlans([]);
                    setError("");
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                Распределить поровну
              </Button>
            </div>
            {eligible.length ? (
              <div className="bridge-account-list">
                {eligible.map((w) => (
                  <div className="bridge-account-row" key={w.id}>
                    <CheckBox
                      checked={selected.includes(w.id)}
                      disabled={!!busy}
                      label={
                        withdrawal ? `Вывести ${w.name}` : `Пополнить ${w.name}`
                      }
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
                    <Field
                      label={
                        withdrawal ? "Сумма pUSD" : `Сумма ${network.symbol}`
                      }
                    >
                      <Input
                        disabled={!!busy}
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        aria-label={`Сумма для ${w.name}`}
                        aria-invalid={
                          selected.includes(w.id) && !!amountIssue(w.id)
                        }
                        aria-describedby={`funding-amount-${w.id}-hint`}
                        value={amounts[w.id] ?? "0"}
                        onChange={(e) => {
                          setAmounts((a) => ({
                            ...a,
                            [w.id]: e.target.value,
                          }));
                          setPlans([]);
                        }}
                        placeholder="0"
                      />
                      {selected.includes(w.id) && (
                        <small
                          id={`funding-amount-${w.id}-hint`}
                          className={
                            amountIssue(w.id) ? "field-error" : "field-hint"
                          }
                        >
                          {amountIssue(w.id) ||
                            (withdrawal
                              ? "Списывается в pUSD"
                              : `Получатель получит pUSD в Polygon`)}
                        </small>
                      )}
                    </Field>
                  </div>
                ))}
              </div>
            ) : (
              <Empty
                title="Добавьте аккаунты Polymarket"
                description="На странице «Кошельки» укажите адрес Polymarket и подтвердите владельца."
                action={
                  <Link className="button" href="/wallets">
                    Открыть кошельки
                  </Link>
                }
              />
            )}
            <Button
              variant="primary"
              disabled={!!busy || !!calculationIssue}
              aria-describedby="funding-calculation-help"
              onClick={() =>
                run("Проверяем маршруты и комиссии…", async () => {
                  if (
                    !source ||
                    source.chainId !== chain ||
                    source.token.toLowerCase() !== token.toLowerCase() ||
                    !selected.length ||
                    !Number.isFinite(total) ||
                    (!withdrawal && total > source.balance)
                  )
                    throw Error(
                      `Проверьте подключение Main и доступный баланс ${network.symbol}.`,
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
                      direction: withdrawal ? "Withdrawal" : "Deposit",
                      id: crypto.randomUUID(),
                      walletId: id,
                      source: source.address,
                      chainId: chain,
                      token,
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
            <p
              id="funding-calculation-help"
              className="field-hint"
              role="status"
            >
              {calculationIssue ||
                "Расчёт покажет маршрут и комиссии. Деньги ещё не отправляются."}
            </p>
          </>
          {withdrawal && (
            <a
              className="text-link"
              href="https://polymarket.com/portfolio"
              target="_blank"
              rel="noopener noreferrer"
            >
              Вывести на Polymarket <ExternalLink size={13} />
            </a>
          )}
          {busy && <p role="status">{busy}</p>}
          <ErrorMessage>{error}</ErrorMessage>
          {notice && <p role="status">{notice}</p>}
        </Panel>
        <Panel className="bridge-review">
          <div className="compact-section-heading">
            <h2>Подтверждение</h2>
            <InfoTip label="Подтверждение перевода">
              {withdrawal
                ? "Каждый вывод подтверждает владелец соответствующего счёта. Возможны ограничения получателей на Polymarket."
                : "MetaMask запрашивает подтверждение для каждой транзакции. Зачисление подтверждается отдельно после обработки мостом."}
            </InfoTip>
          </div>
          <>
            <DetailRow label="Источник">
              {withdrawal
                ? "Аккаунт Polymarket (Polygon)"
                : `Main (${network.chain.name})`}
            </DetailRow>
            <DetailRow label="Получатель">
              {withdrawal
                ? mainAddress
                  ? `Main (${network.chain.name})`
                  : "Main не выбран"
                : selected.length
                  ? wallets
                      .filter((w) => selected.includes(w.id))
                      .map((w) => w.name)
                      .join(", ") + " (Polygon)"
                  : "Счета не выбраны"}
            </DetailRow>
            <DetailRow
              label={
                withdrawal
                  ? "К выводу pUSD"
                  : `Сумма списания ${network.symbol}`
              }
            >
              <CounterText>{money(total)}</CounterText>
            </DetailRow>
            {missingOwners.length > 0 && (
              <div className="withdrawal-owners">
                <p>Для вывода подключите владельцев в этом браузере.</p>
                {missingOwners.map((wallet) => (
                  <Button
                    key={wallet.id}
                    disabled={!!busy}
                    onClick={() => setAccessWallet(wallet)}
                  >
                    Подключить владельца {wallet.name}
                  </Button>
                ))}
              </div>
            )}
            {accessWallet && (
              <WithdrawalAccess
                key={accessWallet.id}
                wallet={accessWallet}
                onClose={() => setAccessWallet(null)}
              />
            )}
            {plans.filter((p) => p.status === "Prepared").length > 1 && (
              <Button
                variant="primary"
                disabled={!!busy || missingOwners.length > 0}
                onClick={() =>
                  run(
                    withdrawal
                      ? "Подтверждайте вывод владельцами счетов…"
                      : "Подтверждайте переводы Main в MetaMask…",
                    async () => {
                      try {
                        const onSent = (p: BridgePlan) =>
                          setPlans((old) =>
                            old.map((i) => (i.id === p.id ? p : i)),
                          );
                        const count = withdrawal
                          ? await sendWithdrawalBatch(plans, wallets, onSent)
                          : await sendDepositBatch(plans, onSent);
                        setNotice(
                          `Отправлено переводов: ${count}. Зачисления подтверждаются отдельно.`,
                        );
                      } finally {
                        await load();
                      }
                    },
                  )
                }
              >
                {withdrawal
                  ? "Вывести со всех выбранных счетов"
                  : "Отправить все подготовленные переводы"}
              </Button>
            )}
            {plans.length ? (
              plans.map((p) => (
                <div className="bridge-plan" key={p.id}>
                  <h3>
                    {allWallets.find((w) => w.id === p.wallet_id)?.name ??
                      "Аккаунт Polymarket"}
                  </h3>
                  <DetailRow
                    label={
                      p.direction === "Withdrawal"
                        ? "Списывается pUSD"
                        : `Отправляете ${fundingNetwork(p.chain_id, p.token_address).symbol}`
                    }
                  >
                    {formatUnits(BigInt(p.amount_base_units), 6)}
                  </DetailRow>
                  <DetailRow
                    label={
                      p.direction === "Withdrawal"
                        ? "Ожидается USDC на Main"
                        : "Ожидается pUSD"
                    }
                  >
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
                  <details className="bridge-address-details">
                    <summary>Адреса перевода</summary>
                    <span className="muted">
                      Адрес моста ({fundingNetwork(p.chain_id).chain.name})
                    </span>
                    <code>
                      {p.bridge_address === zeroAddress
                        ? "Создаётся при подтверждении вывода"
                        : p.bridge_address}
                    </code>
                    <span className="muted">
                      {p.direction === "Withdrawal"
                        ? `Main (${fundingNetwork(p.destination_chain_id ?? 137).chain.name})`
                        : "Конечный аккаунт Polymarket (Polygon)"}
                    </span>
                    <code>{p.recipient_address ?? p.trading_address}</code>
                  </details>
                  <p>{bridgeStatusLabel(p.status)}</p>
                  {p.status === "Prepared" && !pendingBridgeHashes()[p.id] ? (
                    <Button
                      variant="primary"
                      disabled={
                        !!busy ||
                        (p.direction === "Withdrawal" &&
                          !wallets.some(
                            (w) => w.id === p.wallet_id && !needsOwner(w),
                          ))
                      }
                      onClick={() =>
                        run("Подтвердите перевод в MetaMask…", async () => {
                          const w = wallets.find((w) => w.id === p.wallet_id);
                          if (!w) throw Error("Аккаунт Polymarket не найден.");
                          const r =
                            p.direction === "Withdrawal"
                              ? await sendBridgeWithdrawal(p, w)
                              : await sendBridgeDeposit(p);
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
                      {p.direction === "Withdrawal"
                        ? "pUSD"
                        : fundingNetwork(p.chain_id, p.token_address).symbol}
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
              <div className="bridge-empty-review">
                <ArrowDownLeft size={24} aria-hidden="true" />
                <strong>Переводы ещё не рассчитаны</strong>
                <span>Расчёт появится после выбора счетов и суммы.</span>
              </div>
            )}
          </>
        </Panel>
      </div>
      <BridgeHistory
        history={history}
        wallets={allWallets}
        busy={!!busy}
        recovery={recovery}
        onRecovery={(id, hash) =>
          setRecovery((old) => ({ ...old, [id]: hash }))
        }
        onRecover={(plan, hash) =>
          void run("Проверяем хеш без повторной отправки…", async () => {
            await bridgeAction({ action: "submitted", id: plan.id, hash });
            await load();
          })
        }
        onCheck={(plan) =>
          void run("Проверяем перевод…", () => refreshPlan(plan))
        }
        onRefresh={() =>
          void run("Обновляем журнал…", async () => {
            await load();
            for (const [id, hash] of Object.entries(
              pendingBridgeHashes(),
            ).filter(([id]) => history.some((plan) => plan.id === id)))
              await bridgeAction({ action: "submitted", id, hash });
            for (const [id, relayerId] of Object.entries(
              pendingRelayerIds(),
            ).filter(([id]) => history.some((plan) => plan.id === id)))
              await bridgeAction({ action: "submitted", id, relayerId });
            await load();
          })
        }
      />
    </>
  );
}
