"use client";
import {
  chooseWalletAccount,
  requireWalletAccount,
  walletError,
} from "@/domain/injected-wallet";
import { sessionSetupStep } from "@/domain/session-setup";
import type { Wallet } from "@/domain/types";
import {
  activeTradingSession,
  ownerClients,
  pendingTradingKeys,
  relayerOwners,
  restoringTradingSessions,
  subscribeWalletSessions,
  tradingSessionErrors,
  walletSessionsVersion,
} from "@/domain/wallet-sessions";
import type { SessionKey } from "@polymarket/client";
import {
  Check,
  ChevronDown,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ConnectWallet } from "./connect-wallet";
import {
  Badge,
  Button,
  ErrorMessage,
  Field,
  Input,
  Modal,
  accessDeadline,
  shortAddress,
} from "./ui";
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
  const [reconnecting, setReconnecting] = useState(false);
  const keyField = useRef<HTMLDetailsElement>(null);
  const sessionHelpId = useId();
  const owner = ownerClients.get(wallet.tradingWalletAddress.toLowerCase());
  const gasless = relayerOwners.has(wallet.tradingWalletAddress.toLowerCase());
  const session = activeTradingSession(wallet.tradingWalletAddress);
  const connected = !!session?.persistent;
  const address = wallet.tradingWalletAddress.toLowerCase();
  const pendingSave = pendingTradingKeys.has(address);
  const restoring = restoringTradingSessions.has(address);
  const showSetup = (!connected && !restoring) || reconnecting || pendingSave;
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
    check: "Проверим тип счёта и разрешения.",
    connect: "Подключите владельца и Relayer API Key для первой настройки.",
    verify:
      "Подтвердите, что выбранный аккаунт MetaMask управляет этим счётом.",
    approve: "Разрешите контрактам Polymarket выполнять торговые операции.",
    authorize:
      "Один раз подтвердите доступ. Он восстановится при следующем входе без MetaMask.",
    connected: "Покупки, продажи и отмена своих заявок работают без MetaMask.",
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
      if (clearKey) setReconnecting(false);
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
        <div className="wallet-setup-title">
          <ShieldCheck size={19} aria-hidden="true" />
          <h3>Доступ к торговле</h3>
          <Badge
            tone={
              session?.persistent || (ready?.verified && ready?.approved)
                ? "positive"
                : "neutral"
            }
          >
            {session?.persistent
              ? "Подключён"
              : ready?.verified && ready?.approved
                ? "Разрешения готовы"
                : !ready
                  ? "Проверяем…"
                  : "Нужна настройка"}
          </Badge>
        </div>
      </div>
      {restoring && !session && (
        <p className="wallet-setup-note" role="status">
          Восстанавливаем сохранённый доступ…
        </p>
      )}
      {connected && (
        <dl className="wallet-access-facts wallet-access-expiry">
          <div>
            <dt>Действует до</dt>
            <dd>{accessDeadline(session!.session.validUntil)}</dd>
          </div>
        </dl>
      )}
      <ErrorMessage>{savedError}</ErrorMessage>
      <details className="wallet-access-details" open={!connected}>
        <summary>
          <span>
            {connected ? "Сведения о подключении" : "Владелец и разрешения"}
          </span>
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <div className="wallet-owner-settings">
          <dl className="wallet-access-facts">
            <div>
              <dt>Тип счёта</dt>
              <dd>{ready?.walletTypeName ?? "Проверяем…"}</dd>
            </div>
            <div>
              <dt>Счёт Polymarket</dt>
              <dd>
                <code title={wallet.tradingWalletAddress}>
                  {shortAddress(wallet.tradingWalletAddress)}
                </code>
              </dd>
            </div>
            <div>
              <dt>Владелец MetaMask</dt>
              <dd>
                <code title={wallet.signerAddress || undefined}>
                  {wallet.signerAddress
                    ? shortAddress(wallet.signerAddress)
                    : "Не подключён"}
                </code>
              </dd>
            </div>
            <div>
              <dt>Владелец</dt>
              <dd className={ready?.verified ? "positive" : ""}>
                {ready?.verified && <Check size={15} aria-hidden="true" />}
                {!ready
                  ? "Проверяем…"
                  : ready.verified
                    ? "Подтверждён"
                    : "Не подтверждён"}
              </dd>
            </div>
            <div>
              <dt>Разрешения</dt>
              <dd className={ready?.approved ? "positive" : ""}>
                {ready?.approved && <Check size={15} aria-hidden="true" />}
                {!ready
                  ? "Проверяем…"
                  : ready.approved
                    ? "Выданы"
                    : "Не выданы"}
              </dd>
            </div>
          </dl>
          {showSetup && (
            <div className="wallet-access-owner-actions">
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
              {!ready?.reason && !ready?.verified && (
                <Button
                  disabled={!!busy || !ready?.deployed}
                  onClick={() =>
                    action("Подтвердите владельца в MetaMask…", (api) =>
                      api.confirmWalletOwner(wallet),
                    )
                  }
                >
                  Подтвердить для пополнения
                </Button>
              )}
            </div>
          )}
          {showSetup && !ready?.reason && !ready?.verified && (
            <p className="wallet-setup-note">
              Для пополнения достаточно подтверждения владельца. Relayer API Key
              для Main не нужен.
            </p>
          )}
          {ready?.reason ? (
            <div className="wallet-access-section">
              <p className="wallet-setup-note">
                {ready.reason} Main можно использовать как источник средств в
                «Переводах».
              </p>
              <Button onClick={() => setAdd(true)}>
                Добавить правильный аккаунт Polymarket
              </Button>
            </div>
          ) : (
            <>
              {showSetup && (
                <details
                  ref={keyField}
                  className="wallet-key-field"
                  open={(!owner && !connected) || pendingSave || reconnecting}
                >
                  <summary>
                    <span>
                      {connected
                        ? "Переподключение доступа"
                        : "Подключение и Relayer API Key"}
                    </span>
                    <ChevronDown size={17} aria-hidden="true" />
                  </summary>
                  <div className="wallet-access-section">
                    <Field label="Relayer API Key владельца">
                      <Input
                        disabled={!!busy || !ready || !!ready.reason}
                        type="password"
                        value={key}
                        onChange={(e) => setKey(e.target.value)}
                        maxLength={300}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="Relayer API Key"
                      />
                    </Field>
                    <p className="wallet-setup-note">
                      Ключ используется только при настройке и не сохраняется.
                    </p>
                    <Button
                      variant="primary"
                      disabled={
                        !!busy || restoring || (!key.trim() && !pendingSave)
                      }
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
                        : connected
                          ? "Обновить подключение"
                          : ready?.walletType === 3
                            ? "Подключить постоянную торговлю"
                            : owner
                              ? "Переподключить владельца"
                              : ready?.deployed
                                ? "Подтвердить владельца и подключить"
                                : "Активировать счёт и подключить"}
                    </Button>
                    <details className="wallet-access-help">
                      <summary>Где взять ключ и как хранится доступ</summary>
                      <p>
                        Выберите владельца этого счёта в MetaMask. В Polymarket
                        откройте «Настройки → API Keys → Relayer API Keys».
                        Signer Address ключа должен совпадать с адресом
                        владельца выше.
                      </p>
                      <a
                        className="text-link"
                        href="https://polymarket.com/settings?tab=api-keys"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Открыть настройки Polymarket <ExternalLink size={14} />
                      </a>
                      <p>
                        При первой настройке подтвердите запросы MetaMask.
                        Выданные разрешения повторно не запрашиваются. Отдельный
                        ключ только для торговли хранится на сервере в
                        зашифрованном виде и восстанавливается после входа в
                        PolyDesk.
                      </p>
                    </details>
                  </div>
                </details>
              )}
              {showSetup && !ready?.approved && (
                <div className="wallet-access-section">
                  <Button
                    disabled={!!busy || !owner || !gasless || !ready?.verified}
                    onClick={() =>
                      action("Разрешения…", (api) => api.approveAccount(wallet))
                    }
                  >
                    Выдать торговые разрешения
                  </Button>
                  {(!owner || !gasless || !ready?.verified) && (
                    <p className="wallet-setup-note">
                      Сначала подключите владельца с API-ключом и подтвердите
                      счёт.
                    </p>
                  )}
                </div>
              )}
              {ready?.walletType === 3 && (
                <details className="wallet-access-keys">
                  <summary>
                    <span>Управление ключами</span>
                    <ChevronDown size={17} aria-hidden="true" />
                  </summary>
                  <div className="wallet-access-section">
                    <div className="wallet-access-owner-actions">
                      <Button
                        disabled={
                          !!busy ||
                          wallet.walletType !== "injected" ||
                          !wallet.signerAddress
                        }
                        onClick={() =>
                          action("Обновление разрешений…", async (api) =>
                            setSessions(await api.listTradingSessions(wallet)),
                          )
                        }
                      >
                        Показать ключи
                      </Button>
                      {connected && !reconnecting && (
                        <Button
                          disabled={!!busy}
                          onClick={() => setReconnecting(true)}
                        >
                          Переподключить доступ
                        </Button>
                      )}
                      {connected && reconnecting && (
                        <Button
                          disabled={!!busy}
                          onClick={() => {
                            setReconnecting(false);
                            setKey("");
                          }}
                        >
                          Отменить переподключение
                        </Button>
                      )}
                    </div>
                    {!owner && (
                      <p className="wallet-setup-note">
                        Просмотр и отзыв ключей подтверждаются владельцем в
                        MetaMask.
                      </p>
                    )}
                    {sessions?.length === 0 && (
                      <p className="wallet-setup-note">
                        Разрешённых ключей нет.
                      </p>
                    )}
                    {sessions?.map((s) => (
                      <div className="wallet-session-row" key={s.address}>
                        <span>
                          <code title={s.address}>
                            {shortAddress(s.address)}
                          </code>
                          <small>
                            {s.scopes.join(", ")} — до{" "}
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
                              setSessions(
                                await api.listTradingSessions(wallet),
                              );
                            })
                          }
                        >
                          Отозвать
                        </Button>
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}
        </div>
      </details>
      {!ready?.reason &&
        ready?.walletType === 3 &&
        !connected &&
        !restoring && (
          <div className="wallet-access-next">
            <p id={sessionHelpId} className="wallet-setup-note">
              {sessionHelp}
            </p>
            <Button
              variant="primary"
              disabled={!!busy || restoring}
              aria-describedby={sessionHelpId}
              onClick={() => {
                if (sessionStep === "connect") {
                  keyField.current
                    ?.closest(".wallet-access-details")
                    ?.setAttribute("open", "");
                  if (keyField.current) keyField.current.open = true;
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
                  connect: "Настроить торговый доступ",
                  verify: "Подтвердить владельца",
                  approve: "Выдать торговые разрешения",
                  authorize: pendingSave
                    ? "Сохранить доступ повторно"
                    : "Включить постоянный доступ",
                  connected: "Доступ подключён",
                }[sessionStep]
              }
            </Button>
          </div>
        )}
      <div className="wallet-access-actions">
        <Button
          disabled={!!busy}
          onClick={() =>
            action("Проверяем…", (api) => api.restoreSavedTrading(wallet))
          }
        >
          <RefreshCw size={16} />
          Проверить готовность
        </Button>
        {connected && (
          <Button
            className="wallet-disconnect"
            disabled={!!busy}
            onClick={() => setForget(true)}
          >
            Отключить автоподключение
          </Button>
        )}
      </div>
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
