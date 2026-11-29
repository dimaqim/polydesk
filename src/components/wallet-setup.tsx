"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Check,
  ExternalLink,
  ShieldCheck,
  KeyRound,
  RefreshCw,
} from "lucide-react";
import type { SessionKey } from "@polymarket/client";
import type { Wallet } from "@/domain/types";
import {
  ownerClients,
  tradingClients,
  subscribeWalletSessions,
  walletSessionsVersion,
} from "@/domain/wallet-sessions";
import {
  Badge,
  Button,
  DetailRow,
  ErrorMessage,
  Field,
  Input,
  shortAddress,
} from "./ui";
import { ConnectWallet } from "./connect-wallet";
type Readiness = {
  verified: boolean;
  deployed: boolean;
  approved: boolean;
  walletType: number | null;
  walletTypeName: string;
  reason?: string;
};
export function WalletSetup({ wallet }: { wallet: Wallet }) {
  useSyncExternalStore(subscribeWalletSessions, walletSessionsVersion, () => 0);
  const [ready, setReady] = useState<Readiness | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [key, setKey] = useState("");
  const [sessions, setSessions] = useState<SessionKey[] | null>(null);
  const [add, setAdd] = useState(false);
  const owner = ownerClients.get(wallet.tradingWalletAddress.toLowerCase());
  const session = tradingClients.get(wallet.tradingWalletAddress.toLowerCase());
  async function refresh(signal?: AbortSignal) {
    const r = await fetch(
      `/api/wallets/readiness?walletId=${encodeURIComponent(wallet.id)}`,
      { cache: "no-store", signal },
    );
    const b = await r.json();
    if (!r.ok) throw Error(b.error);
    setReady(b);
  }
  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal).catch((e) => {
      if (e.name !== "AbortError") setError(e.message);
    });
    return () => controller.abort();
  }, [wallet.id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function action(
    label: string,
    run: (api: typeof import("@/domain/live-wallet")) => Promise<unknown>,
  ) {
    setBusy(label);
    setError("");
    try {
      await run(await import("@/domain/live-wallet"));
      await refresh();
    } catch (e) {
      setError(
        e instanceof Error && /[А-Яа-яЁё]/.test(e.message)
          ? e.message
          : "Polymarket не подтвердил операцию. Проверьте выбранный аккаунт MetaMask, Relayer API Key и повторите попытку.",
      );
    } finally {
      setBusy("");
      setKey("");
    }
  }
  return (
    <section
      className="wallet-setup"
      aria-label="Настройка реальной торговли"
      aria-busy={!!busy}
    >
      <div className="wallet-setup-heading">
        <ShieldCheck size={20} />
        <h3>Доступ к торговле</h3>
        <Badge
          tone={ready?.verified && ready?.approved ? "positive" : "neutral"}
        >
          {ready?.verified && ready?.approved
            ? "Разрешения готовы"
            : "Требуется настройка"}
        </Badge>
      </div>
      <DetailRow label="Тип счёта">
        {ready?.walletTypeName ?? "Проверяем…"}
      </DetailRow>
      <DetailRow label="Владелец подтверждён">
        {ready?.verified ? <Check size={18} aria-label="Да" /> : "Нет"}
      </DetailRow>
      <DetailRow label="Торговые разрешения">
        {ready?.approved ? "Выданы" : "Не подтверждены"}
      </DetailRow>
      {ready?.reason ? (
        <>
          <p className="muted">
            {ready.reason} Подключённый Main можно использовать как источник
            средств в «Переводах».
          </p>
          <Button onClick={() => setAdd(true)}>
            Добавить правильный торговый счёт
          </Button>
        </>
      ) : (
        <>
          <p className="muted">
            Выберите в MetaMask владельца этого счёта. На Polymarket откройте
            «Настройки → API Keys → Relayer API Keys». Signer Address ключа
            должен совпадать с адресом владельца выше.
          </p>
          <a
            className="text-link"
            href="https://polymarket.com/settings?tab=api-keys"
            target="_blank"
            rel="noopener noreferrer"
          >
            Открыть настройки Polymarket <ExternalLink size={14} />
          </a>
          <Field label="Relayer API Key владельца">
            <Input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              maxLength={300}
              autoComplete="off"
              spellCheck={false}
              placeholder="Только для текущей вкладки"
            />
          </Field>
          <Button
            variant="primary"
            disabled={!!busy || !key.trim()}
            onClick={() =>
              action("Подключение…", (api) => api.setupAccount(wallet, key))
            }
          >
            <KeyRound size={16} />
            {owner
              ? "Переподключить владельца"
              : "Подтвердить владельца и подключить"}
          </Button>
          <p className="muted">
            Ключ не сохраняется на сервере или в хранилище браузера. CLOB-доступ
            создаётся через подпись MetaMask. После перезагрузки потребуется
            переподключение.
          </p>
          <Button
            disabled={!!busy || !owner || !ready?.verified || ready.approved}
            onClick={() =>
              action("Разрешения…", (api) => api.approveAccount(wallet))
            }
          >
            Выдать торговые разрешения
          </Button>
          {ready?.walletType === 3 && (
            <>
              <div className="wallet-setup-heading">
                <h3>Несколько аккаунтов без переключения</h3>
                <Badge tone={session ? "positive" : "neutral"}>
                  {session ? "Сессия подключена" : "Не подключено"}
                </Badge>
              </div>
              <p className="muted">
                Разрешение CLOB позволяет покупать, продавать и отменять заявки,
                без вывода средств. Ключ находится только в памяти этой вкладки;
                разрешение на Polymarket действует до 180 дней. После закрытия
                вкладки старое разрешение можно отозвать ниже.
              </p>
              <Button
                disabled={
                  !!busy ||
                  !owner ||
                  !ready.verified ||
                  !ready.approved ||
                  !!session
                }
                onClick={() =>
                  action("Разрешите сессию в MetaMask…", (api) =>
                    api.authorizeTradingSession(wallet),
                  )
                }
              >
                Разрешить торговлю в этой вкладке
              </Button>
              <Button
                disabled={!!busy || !owner}
                onClick={() =>
                  action("Обновление разрешений…", async (api) =>
                    setSessions(await api.listTradingSessions(wallet)),
                  )
                }
              >
                Показать разрешённые ключи
              </Button>
              {sessions?.map((s) => (
                <div className="wallet-session-row" key={s.address}>
                  <span>
                    <code>{shortAddress(s.address)}</code>
                    <small>
                      {s.scopes.join(", ")} · до{" "}
                      {new Date(s.validUntil * 1000).toLocaleDateString(
                        "ru-RU",
                      )}
                    </small>
                  </span>
                  <Button
                    disabled={!!busy}
                    onClick={() =>
                      action("Отзываем…", async (api) => {
                        await api.revokeTradingSession(wallet, s.address);
                        setSessions(await api.listTradingSessions(wallet));
                      })
                    }
                  >
                    Отозвать
                  </Button>
                </div>
              ))}
            </>
          )}
        </>
      )}
      <Button
        variant="ghost"
        disabled={!!busy}
        onClick={() => action("Проверяем…", () => refresh())}
      >
        <RefreshCw size={15} />
        Проверить готовность
      </Button>
      {busy && <p role="status">{busy}</p>}
      <ErrorMessage>{error}</ErrorMessage>
      {add && (
        <ConnectWallet
          open
          onClose={() => setAdd(false)}
          initialName={wallet.name}
        />
      )}
    </section>
  );
}
