"use client";
import { ProviderBrand, ProviderLogo } from "./provider-brand";
import { WalletMark } from "./ui";
import { InfoTip } from "./ui";
import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, Copy, Check, RefreshCw } from "lucide-react";
import { useWorkspace } from "@/domain/store";
import { accountMap } from "@/domain/account-map";
import {
  activeTradingSession,
  restoringTradingSessions,
  tradingSessionErrors,
  subscribeWalletSessions,
  walletSessionsVersion,
} from "@/domain/wallet-sessions";
import { type Wallet } from "@/domain/types";
import { fundingNetwork } from "@/domain/bridge";
import {
  Badge,
  Button,
  ErrorMessage,
  Modal,
  Panel,
  accessDeadline,
} from "./ui";
import { WalletSetup } from "./wallet-setup";

function Address({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="account-address">
      <span className="address-label">
        {label.includes("MetaMask") && <ProviderLogo provider="metamask" />}
        {label.includes("Polymarket") && <ProviderLogo provider="polymarket" />}
        {label}
      </span>
      <div>
        <code>
          <span className="address-part">{value.slice(0, 21)}</span>
          <wbr />
          <span className="address-part">{value.slice(21)}</span>
        </code>
        <Button
          aria-label={`Копировать: ${label}`}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              setCopied(true);
              setError("");
            } catch {
              setError("Выделите и скопируйте адрес вручную.");
            }
          }}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </Button>
      </div>
      {error && <small>{error}</small>}
    </div>
  );
}

export function AccountsPage() {
  const data = useWorkspace((state) => state.data);
  useSyncExternalStore(subscribeWalletSessions, walletSessionsVersion, () => 0);
  const [previousMain, setPreviousMain] = useState("");
  const [selected, setSelected] = useState<Wallet | null>(null);
  const [found, setFound] = useState<
    Record<string, { address: string; type: string }[]>
  >({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const source = data.settings.fundingSource;
  const groups = accountMap(
    data.wallets,
    source?.address ?? previousMain,
  ).filter((group) => group.main || group.trading.length);
  useEffect(() => {
    if (source?.address) return;
    const controller = new AbortController();
    fetch("/api/bridge", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const body = await response.json();
        const previous = body.transfers?.find(
          (plan: { direction?: string }) =>
            !plan.direction || plan.direction === "Deposit",
        );
        if (!controller.signal.aborted && previous)
          setPreviousMain(previous.source_address);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [source?.address]);
  async function attach(address: string, owner: string, name: string) {
    setBusy(owner);
    setError("");
    try {
      const previous = useWorkspace
        .getState()
        .data.wallets.find(
          (wallet) =>
            wallet.tradingWalletAddress.toLowerCase() === address.toLowerCase(),
        );
      if (previous?.archived)
        await useWorkspace.getState().removeWallets([previous.id], true);
      useWorkspace.getState().attachWallet(address, owner, name);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function discover(owner: string) {
    setBusy(owner);
    setError("");
    try {
      const response = await fetch(
        `/api/wallets/discover?owner=${encodeURIComponent(owner)}`,
        { cache: "no-store" },
      );
      const body = await response.json();
      if (!response.ok) throw Error(body.error);
      setFound((old) => ({ ...old, [owner]: body.accounts }));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="accounts-page">
      <Panel className="account-guide">
        <div className="account-funding-flow">
          <span>
            <strong>
              <ProviderBrand provider="metamask" /> · Main
            </strong>
            <span className="account-flow-caption">
              {source
                ? fundingNetwork(source.chainId, source.token).symbol +
                  " · " +
                  fundingNetwork(source.chainId, source.token).chain.name
                : "USDC"}{" "}
              <InfoTip label="Сети и балансы">
                MetaMask хранит деньги в выбранной сети. Балансы Ethereum и
                Polygon независимы.
              </InfoTip>
            </span>
          </span>
          <span className="account-flow-connection" aria-hidden="true">
            <ArrowRight size={52} strokeWidth={1.5} />
            <i />
          </span>
          <span>
            <strong>Мост Polymarket</strong>
            <span className="account-flow-caption">
              Перевод между сетями{" "}
              <InfoTip label="Почему адреса отличаются">
                MetaMask — адрес владельца. Polymarket — отдельный адрес с
                деньгами для торговли. Мост переводит средства между ними.
              </InfoTip>
            </span>
          </span>
          <span className="account-flow-connection" aria-hidden="true">
            <ArrowRight size={52} strokeWidth={1.5} />
            <i />
          </span>
          <span>
            <strong>
              <ProviderBrand provider="polymarket" />
            </strong>
            pUSD · Polygon
          </span>
        </div>
      </Panel>
      <ErrorMessage>{error}</ErrorMessage>
      <div className="account-map-grid">
        {groups.map((group) => (
          <Panel className="account-map-card" key={group.owner}>
            <div className="compact-section-heading">
              <h2>
                <WalletMark
                  name={group.name}
                  color={group.trading[0]?.color ?? "#6256a4"}
                  identity={group.trading[0]?.id ?? group.owner}
                />
                {group.name}
              </h2>
              <Badge>
                {group.main
                  ? "Основной"
                  : group.trading.length
                    ? "Торговый"
                    : "Не настроен в PolyDesk"}
              </Badge>
            </div>
            <Address label={"Адрес MetaMask"} value={group.owner} />
            <div className="account-funding-row">
              <span>Пополнение</span>
              <Link href="/funding">
                {group.main && source
                  ? `${fundingNetwork(source.chainId, source.token).symbol} · ${fundingNetwork(source.chainId, source.token).chain.name}`
                  : "Переводы"}
              </Link>
              <InfoTip label={`Пополнение ${group.name}`}>
                {group.main
                  ? "Main пополняет аккаунты Polymarket. Сеть и токен выбираются в переводах."
                  : "Деньги в MetaMask и баланс Polymarket находятся на разных адресах. Пополняйте аккаунт через страницу переводов."}
              </InfoTip>
            </div>
            {group.trading.map((wallet) => {
              const key = wallet.tradingWalletAddress.toLowerCase();
              const session = activeTradingSession(key);
              const restoring = restoringTradingSessions.has(key);
              return (
                <div className="account-trading-link" key={wallet.id}>
                  <Address
                    label="Адрес Polymarket"
                    value={wallet.tradingWalletAddress}
                  />
                  <div className="account-access-status">
                    <Badge tone={session?.persistent ? "positive" : "neutral"}>
                      {session?.persistent
                        ? "Торговый доступ включён"
                        : restoring
                          ? "Проверяем доступ…"
                          : "Нужна настройка"}
                    </Badge>
                    {session?.persistent && (
                      <InfoTip label={`Срок доступа ${wallet.name}`}>
                        До {accessDeadline(session.session.validUntil)}. Этот
                        ключ разрешает торговлю, вывод средств подтверждает
                        владелец отдельно.
                      </InfoTip>
                    )}
                  </div>
                  {tradingSessionErrors.get(key) && (
                    <ErrorMessage>{tradingSessionErrors.get(key)}</ErrorMessage>
                  )}
                  <Button onClick={() => setSelected(wallet)}>
                    {session?.persistent
                      ? "Настройки доступа"
                      : "Настроить доступ"}
                  </Button>
                </div>
              );
            })}
            {!group.main && !group.trading.length && (
              <>
                <p>
                  Адрес MetaMask известен. Активного торгового подключения этого
                  владельца в PolyDesk нет.
                </p>
                <Button
                  disabled={!!busy}
                  onClick={() => void discover(group.owner)}
                >
                  <RefreshCw size={15} />
                  {busy === group.owner
                    ? "Ищем счёт…"
                    : "Найти счёт Polymarket"}
                </Button>
                {found[group.owner]?.map((account) => (
                  <div className="account-trading-link" key={account.address}>
                    <Address
                      label={`Найден ${account.type}`}
                      value={account.address}
                    />
                    <Button
                      disabled={!!busy}
                      onClick={() =>
                        void attach(account.address, group.owner, group.name)
                      }
                    >
                      Добавить этот аккаунт Polymarket
                    </Button>
                  </div>
                ))}
                {found[group.owner]?.length === 0 && (
                  <p>
                    Развёрнутый счёт не найден. Войдите на Polymarket этим
                    аккаунтом MetaMask и завершите настройку там.
                  </p>
                )}
              </>
            )}
          </Panel>
        ))}
      </div>
      {!groups.length && (
        <Panel className="account-guide">
          <p>
            Добавьте аккаунт Polymarket в «Кошельках» или выберите Main в
            «Переводах» — связи появятся здесь.
          </p>
          <Link className="button primary" href="/wallets">
            Открыть кошельки
          </Link>
        </Panel>
      )}
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={`Настройка · ${selected?.name ?? ""}`}
        description="Один раз подтвердите владельца и включите постоянный торговый доступ."
      >
        {selected && <WalletSetup key={selected.id} wallet={selected} />}
      </Modal>
    </div>
  );
}
