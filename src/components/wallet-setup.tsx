"use client";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { sessionSetupStep } from "@/domain/session-setup";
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
  activeTradingSession,
  subscribeWalletSessions,
  walletSessionsVersion,
  relayerOwners,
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
import {
  walletError,
  chooseWalletAccount,
  requireWalletAccount,
} from "@/domain/injected-wallet";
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
  const keyField = useRef<HTMLDivElement>(null);
  const sessionHelpId = useId();
  const owner = ownerClients.get(wallet.tradingWalletAddress.toLowerCase());
  const gasless = relayerOwners.has(wallet.tradingWalletAddress.toLowerCase());
  const session = activeTradingSession(wallet.tradingWalletAddress);
  const sessionStep = sessionSetupStep({
    loading: !ready,
    owner: !!owner,
    relayer: gasless,
    verified: !!ready?.verified,
    approved: !!ready?.approved,
    connected: !!session,
  });
  const sessionHelp = {
    check: "Сначала проверим тип счёта и выданные разрешения.",
    connect:
      "Владелец и Relayer API Key не подключены в этой вкладке. После перезагрузки их нужно подключить заново. Кнопка подключения вернёт вас к полю ключа выше.",
    verify:
      "Подключение есть. Следующий шаг — подтвердить, что выбранный аккаунт MetaMask управляет этим счётом.",
    approve:
      "Владелец подключён. Следующий шаг — выдать контрактам Polymarket торговые разрешения.",
    authorize:
      "Всё готово. Разрешите CLOB-сессию один раз, чтобы следующие заявки подписывались без окон MetaMask.",
    connected: "Торговая сессия уже подключена в этой вкладке.",
  }[sessionStep];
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
  }, [wallet.id, wallet.signerAddress, wallet.tradingWalletAddress]); // eslint-disable-line react-hooks/exhaustive-deps
  async function action(
    label: string,
    run: (api: typeof import("@/domain/live-wallet")) => Promise<unknown>,
    clearKey = false,
  ) {
    setBusy(label);
    setError("");
    try {
      await run(await import("@/domain/live-wallet"));
      await refresh();
    } catch (e) {
      setError(`${label.replace(/…$/, "")}: ${walletError(e, "Polymarket")}`);
    } finally {
      setBusy("");
      if (clearKey) setKey("");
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
      <Button
        disabled={!!busy}
        onClick={() =>
          action("Выберите владельца в MetaMask…", async () => {
            await chooseWalletAccount();
            await requireWalletAccount(wallet.signerAddress);
          })
        }
      >
        Выбрать владельца в MetaMask
      </Button>
      <DetailRow label="Владелец подтверждён">
        {ready?.verified ? <Check size={18} aria-label="Да" /> : "Нет"}
      </DetailRow>
      <DetailRow label="Торговые разрешения">
        {ready?.approved ? "Выданы" : "Не подтверждены"}
      </DetailRow>
      <div className="address-box">
        <span>Торговый адрес Polymarket</span>
        <code>{wallet.tradingWalletAddress}</code>
        <span>Владелец MetaMask</span>
        <code>{wallet.signerAddress || "Не подключён"}</code>
      </div>
      <div ref={keyField} className="wallet-key-field">
        <Field label="Relayer API Key владельца">
          <Input
            disabled={!!busy || !ready || !!ready.reason}
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            maxLength={300}
            autoComplete="off"
            spellCheck={false}
            placeholder="Только для текущей вкладки"
          />
        </Field>
      </div>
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
          <Button
            disabled={!!busy || !ready?.deployed || ready.verified}
            onClick={() =>
              action("Подтвердите владельца в MetaMask…", (api) =>
                api.confirmWalletOwner(wallet),
              )
            }
          >
            Подтвердить владельца для пополнения
          </Button>
          <p className="muted">
            Для пополнения достаточно подтверждения владельца. Relayer API Key
            нужен для торговли и вывода через терминал; Main API-ключ не нужен.
          </p>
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
          <Button
            variant="primary"
            disabled={!!busy || !key.trim()}
            onClick={() =>
              action(
                "Подключение…",
                (api) => api.setupAccount(wallet, key),
                true,
              )
            }
          >
            <KeyRound size={16} />
            {owner
              ? "Переподключить владельца"
              : ready?.deployed
                ? "Подтвердить владельца и подключить"
                : "Активировать счёт и подключить"}
          </Button>
          <p className="muted">
            Ключ не сохраняется на сервере или в хранилище браузера. CLOB-доступ
            создаётся через подпись MetaMask. После перезагрузки потребуется
            переподключение.
          </p>
          <Button
            disabled={
              !!busy || !owner || !gasless || !ready?.verified || ready.approved
            }
            onClick={() =>
              action("Разрешения…", (api) => api.approveAccount(wallet))
            }
          >
            Выдать торговые разрешения
          </Button>
          {ready?.walletType === 3 && (
            <>
              <div className="wallet-setup-heading">
                <h3>Торговля без подтверждений MetaMask</h3>
                <Badge tone={session ? "positive" : "neutral"}>
                  {session ? "Сессия подключена" : "Не подключено"}
                </Badge>
              </div>
              <p className="muted">
                Один раз разрешите торговлю для этого счёта. Последующие
                покупки, продажи и отмена собственных заявок подписываются в
                этой вкладке без новых окон MetaMask. Вывод средств сессии
                недоступен. Ключ находится только в памяти этой вкладки;
                разрешение на Polymarket действует до 180 дней. После закрытия
                вкладки старое разрешение можно отозвать ниже.
              </p>
              <Button
                disabled={!!busy || !!session}
                aria-describedby={sessionHelpId}
                onClick={() => {
                  if (sessionStep === "connect") {
                    keyField.current?.scrollIntoView({ block: "center" });
                    keyField.current
                      ?.querySelector("input")
                      ?.focus({ preventScroll: true });
                  } else if (sessionStep === "check")
                    void action("Проверяем…", () => refresh());
                  else if (sessionStep === "verify")
                    void action("Подтвердите владельца в MetaMask…", (api) =>
                      api.confirmWalletOwner(wallet),
                    );
                  else if (sessionStep === "approve")
                    void action("Разрешения…", (api) =>
                      api.approveAccount(wallet),
                    );
                  else if (sessionStep === "authorize")
                    void action("Разрешите сессию в MetaMask…", (api) =>
                      api.authorizeTradingSession(wallet),
                    );
                }}
              >
                {
                  {
                    check: "Проверить готовность счёта",
                    connect: "Сначала подключить владельца и API-ключ",
                    verify: "Подтвердить владельца",
                    approve: "Выдать торговые разрешения",
                    authorize: "Разрешить торговлю в этой вкладке",
                    connected: "Торговая сессия подключена",
                  }[sessionStep]
                }
              </Button>
              <p id={sessionHelpId} className="wallet-session-help">
                {sessionHelp}
              </p>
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
          initialAddress={wallet.tradingWalletAddress}
        />
      )}
    </section>
  );
}
