"use client";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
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
  pendingTradingKeys,
  tradingSessionErrors,
  restoringTradingSessions,
} from "@/domain/wallet-sessions";
import {
  Badge,
  Button,
  DetailRow,
  ErrorMessage,
  Field,
  Input,
  InfoTip,
  shortAddress,
  Modal,
  accessDeadline,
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
  const [forget, setForget] = useState(false);
  const keyField = useRef<HTMLDivElement>(null);
  const sessionHelpId = useId();
  const owner = ownerClients.get(wallet.tradingWalletAddress.toLowerCase());
  const gasless = relayerOwners.has(wallet.tradingWalletAddress.toLowerCase());
  const session = activeTradingSession(wallet.tradingWalletAddress);
  const address = wallet.tradingWalletAddress.toLowerCase();
  const pendingSave = pendingTradingKeys.has(address);
  const restoring = restoringTradingSessions.has(address);
  const savedError = tradingSessionErrors.get(address);
  const sessionStep = pendingSave
    ? "authorize"
    : sessionSetupStep({
        loading: !ready,
        owner: !!owner,
        relayer: gasless,
        verified: !!ready?.verified,
        approved: !!ready?.approved,
        connected: !!session?.persistent,
      });
  const sessionHelp = {
    check: "Сначала проверим тип счёта и выданные разрешения.",
    connect:
      "Один раз подключите владельца и Relayer API Key, чтобы создать постоянный торговый доступ. После сохранения обновление страницы не потребует повторного подключения.",
    verify:
      "Подключение есть. Следующий шаг — подтвердить, что выбранный аккаунт MetaMask управляет этим счётом.",
    approve:
      "Владелец подключён. Следующий шаг — выдать контрактам Polymarket торговые разрешения.",
    authorize:
      "Разрешите торговлю один раз. Доступ сохранится в вашем аккаунте и восстановится при следующем входе без MetaMask.",
    connected:
      "Постоянный торговый доступ подключён. Покупки, продажи и отмена своих заявок не требуют MetaMask.",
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
            : !ready
              ? session?.persistent
                ? "Доступ восстановлен · проверяем разрешения"
                : "Проверяем разрешения…"
              : "Требуется настройка"}
        </Badge>
      </div>
      {restoring && !session && (
        <p role="status">Восстанавливаем сохранённый торговый доступ…</p>
      )}
      {session?.persistent && (
        <div className="wallet-session-help">
          <strong>Постоянный торговый доступ включён</strong>
          <div className="session-deadline">
            До {accessDeadline(session.session.validUntil)}{" "}
            <InfoTip label="О постоянном доступе">
              Восстанавливается после обновления и входа. Покупки, продажи и
              отмена собственных заявок выполняются без MetaMask. Торговый ключ
              не разрешает вывод: его отдельно подтверждает владелец.
            </InfoTip>
          </div>
          <Button disabled={!!busy} onClick={() => setForget(true)}>
            Отключить автоподключение
          </Button>
        </div>
      )}
      <ErrorMessage>{savedError}</ErrorMessage>
      <details open={!session?.persistent}>
        <summary>Подключение владельца и управление разрешениями</summary>
        <div className="wallet-owner-settings">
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
                placeholder="Для первой настройки"
              />
            </Field>
          </div>
          {!ready?.reason && (
            <>
              <Button
                variant="primary"
                disabled={!!busy || restoring || (!key.trim() && !pendingSave)}
                onClick={() =>
                  action(
                    "Подключение…",
                    (api) =>
                      ready?.walletType === 3
                        ? api.setupPersistentTrading(wallet, key)
                        : api.setupAccount(wallet, key),
                    true,
                  )
                }
              >
                <KeyRound size={16} />
                {pendingSave
                  ? "Сохранить доступ повторно"
                  : ready?.walletType === 3
                    ? "Подключить постоянную торговлю"
                    : owner
                      ? "Переподключить владельца"
                      : ready?.deployed
                        ? "Подтвердить владельца и подключить"
                        : "Активировать счёт и подключить"}
              </Button>
              <InfoTip label="О настройке торговли">
                Relayer API Key используется при настройке и не сохраняется.
                Отдельный ключ только для торговли хранится на сервере в
                зашифрованном виде. После входа в ваш аккаунт PolyDesk торговля
                подключается автоматически. При первой настройке подтвердите
                запросы MetaMask; уже выданные разрешения повторно не
                запрашиваются.
              </InfoTip>
            </>
          )}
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
              <InfoTip label="О настройке торговли">
                Для пополнения достаточно подтверждения владельца. Relayer API
                Key нужен для начальной настройки торгового доступа; Main
                API-ключ не нужен.
              </InfoTip>
              <InfoTip label="О настройке торговли">
                Выберите в MetaMask владельца этого счёта. На Polymarket
                откройте «Настройки → API Keys → Relayer API Keys». Signer
                Address ключа должен совпадать с адресом владельца выше.
              </InfoTip>
              <a
                className="text-link"
                href="https://polymarket.com/settings?tab=api-keys"
                target="_blank"
                rel="noopener noreferrer"
              >
                Открыть настройки Polymarket <ExternalLink size={14} />
              </a>
              <Button
                disabled={
                  !!busy ||
                  !owner ||
                  !gasless ||
                  !ready?.verified ||
                  ready.approved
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
                    <Badge tone={session?.persistent ? "positive" : "neutral"}>
                      {session?.persistent
                        ? "Постоянный доступ"
                        : "Не сохранено"}
                    </Badge>
                  </div>
                  <InfoTip label="О настройке торговли">
                    Один раз разрешите торговлю для этого счёта. Последующие
                    покупки, продажи и отмена собственных заявок подписываются
                    без новых окон MetaMask. Доступ сохраняется после закрытия и
                    обновления страницы и действует до 180 дней, пока вы его не
                    отзовёте. Вывод средств требует владельца и отдельного
                    подтверждения.
                  </InfoTip>
                  <Button
                    disabled={!!busy || restoring || !!session?.persistent}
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
                        void action(
                          "Подтвердите владельца в MetaMask…",
                          (api) => api.confirmWalletOwner(wallet),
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
                        authorize: pendingSave
                          ? "Сохранить доступ повторно"
                          : "Включить постоянный торговый доступ",
                        connected: "Постоянный торговый доступ подключён",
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
        </div>
      </details>
      <Button
        variant="ghost"
        disabled={!!busy}
        onClick={() =>
          action("Проверяем…", (api) => api.restoreSavedTrading(wallet))
        }
      >
        <RefreshCw size={15} />
        Проверить готовность
      </Button>
      <Modal
        open={forget}
        onClose={() => setForget(false)}
        title="Отключить автоподключение?"
      >
        <p>
          Сохранённый ключ будет удалён из PolyDesk. Открытые заявки останутся
          на Polymarket. Для полного отзыва разрешения подключите владельца и
          нажмите «Отозвать» в списке ключей.
        </p>
        <ErrorMessage>{error}</ErrorMessage>
        <div className="dialog-footer">
          <Button onClick={() => setForget(false)}>Назад</Button>
          <Button
            disabled={!!busy}
            variant="danger"
            onClick={() =>
              action("Отключаем…", async (api) => {
                await api.forgetTradingSession(wallet);
                setForget(false);
              })
            }
          >
            Отключить
          </Button>
        </div>
      </Modal>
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
