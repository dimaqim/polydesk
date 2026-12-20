"use client";
import type { SecureClient } from "@polymarket/client";
import {
  createPublicClient,
  createSecureClient,
  OrderSide,
  OrderType,
  relayerApiKey,
  SessionKeyKnownScope,
  WalletType,
} from "@polymarket/client";
import { privateKey, signerFrom } from "@polymarket/client/viem";
import { createWalletClient, custom } from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import { polygon } from "viem/chains";
import {
  connectInjectedWallet,
  ensurePolygon,
  requireWalletAccount,
} from "./injected-wallet";
import {
  acknowledgeOrderReads,
  pendingOrderReads,
  rememberOrderRead,
} from "./order-observations";
import { marketPriceBound } from "./order-price";
import { queueLimit, queueSize } from "./order-queue";
import {
  invalidateSessionRestore,
  restoreTradingSession,
  sessionRequest,
  updatingPersistentSessions,
} from "./persistent-sessions";
import { markUncertainTradeProgress } from "./trade-progress";
import { polymarketEnvironment } from "./polymarket-environment";
import type { Market, OrderRequest, State, Wallet } from "./types";
import {
  activeTradingSession,
  ownerClients as clients,
  notifyWalletSessions,
  pendingTradingKeys,
  relayerOwners,
  tradingClients,
  tradingSessionErrors,
  walletSessionEpoch,
} from "./wallet-sessions";
export { restoreTradingSession as restoreSavedTrading } from "./persistent-sessions";
export { clearWalletSessions } from "./wallet-sessions";
async function authenticate(
  wallet?: string,
  expectedSigner?: string,
  relayerKey?: string,
) {
  const epoch = walletSessionEpoch();
  const { provider: injected, account } = await requireWalletAccount(
    expectedSigner,
    true,
  );
  await ensurePolygon(injected);
  const signerClient = createWalletClient({
    account,
    chain: polygon,
    transport: custom(injected),
  });
  const client = await createSecureClient({
    environment: polymarketEnvironment,
    signer: signerFrom(signerClient),
    // An omitted wallet must not trigger SDK deposit-wallet deployment.
    wallet: wallet ?? account,
    ...(relayerKey
      ? { apiKey: relayerApiKey({ key: relayerKey, address: account }) }
      : {}),
  });
  if (
    client.account.walletType === WalletType.EOA ||
    client.account.signerType !== "OWNER"
  )
    throw Error(
      "Укажите торговый адрес из профиля Polymarket, которым управляет выбранный аккаунт MetaMask.",
    );
  if (epoch !== walletSessionEpoch())
    throw Error("Сессия PolyDesk завершена. Войдите снова.");
  clients.set(client.account.wallet.toLowerCase(), client);
  if (relayerKey) relayerOwners.add(client.account.wallet.toLowerCase());
  notifyWalletSessions();
  return client;
}
export async function setupAccount(wallet: Wallet, relayerKey: string) {
  if (!relayerKey.trim() || relayerKey.length > 300)
    throw Error("Введите Relayer API Key этого подписанта.");
  const response = await fetch(
    `/api/wallets/readiness?walletId=${encodeURIComponent(wallet.id)}`,
    { cache: "no-store", signal: AbortSignal.timeout(12000) },
  );
  const ready = await response.json();
  if (!response.ok)
    throw Error(ready.error ?? "Не удалось проверить торговый счёт.");
  if (ready.walletType === null)
    throw Error(ready.reason ?? "Проверьте торговый адрес и владельца.");
  if (!ready.deployed) {
    // The SDK's owner-only gasless setup may deploy a new Deposit Wallet.
    const client = await authenticate(
      wallet.tradingWalletAddress,
      wallet.signerAddress,
      relayerKey.trim(),
    );
    await confirmWalletOwner(wallet);
    return client;
  }
  if (!ready.verified) await confirmWalletOwner(wallet);
  return authenticate(
    wallet.tradingWalletAddress,
    wallet.signerAddress,
    relayerKey.trim(),
  );
}
export async function confirmWalletOwner(wallet: Wallet) {
  if (!wallet.signerAddress)
    throw Error("Сначала подключите владельца через MetaMask.");
  const { provider } = await requireWalletAccount(wallet.signerAddress, true);
  const proof = await fetch("/api/wallets/readiness", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "challenge", walletId: wallet.id }),
  });
  const challenge = await proof.json();
  if (!proof.ok) throw Error(challenge.error);
  const walletClient = createWalletClient({
    chain: polygon,
    transport: custom(provider),
  });
  const signature = await walletClient.signMessage({
    account: wallet.signerAddress as `0x${string}`,
    message: challenge.message,
  });
  const result = await fetch("/api/wallets/readiness", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: "verify",
      walletId: wallet.id,
      token: challenge.token,
      signature,
    }),
  });
  const verified = await result.json();
  if (!result.ok) throw Error(verified.error);
}
export async function connectWithdrawalOwner(
  wallet: Wallet,
  relayerKey: string,
) {
  if (!relayerKey.trim() || relayerKey.length > 300)
    throw Error("Введите Relayer API Key владельца.");
  const response = await fetch(
    `/api/wallets/readiness?walletId=${encodeURIComponent(wallet.id)}`,
    { cache: "no-store", signal: AbortSignal.timeout(12000) },
  );
  const ready = await response.json();
  if (!response.ok) throw Error(ready.error ?? "Не удалось проверить счёт.");
  if (!ready.verified || !ready.deployed)
    throw Error("Подтвердите владельца этого счёта в «Схеме счетов».");
  await authenticate(
    wallet.tradingWalletAddress,
    wallet.signerAddress,
    relayerKey.trim(),
  );
}
export async function withdrawalOwner(wallet: Wallet) {
  if (!relayerOwners.has(wallet.tradingWalletAddress.toLowerCase()))
    throw Error(
      `Подключите владельца счёта ${wallet.name} в разделе «Подтверждение» на этой странице.`,
    );
  return ownerClient(wallet);
}
export async function approveAccount(wallet: Wallet) {
  await (await withdrawalOwner(wallet)).setupTradingApprovals();
}
export async function authorizeTradingSession(wallet: Wallet) {
  const epoch = walletSessionEpoch();
  const address = wallet.tradingWalletAddress.toLowerCase();
  if (activeTradingSession(address)?.persistent) return;
  if (updatingPersistentSessions.has(address))
    throw Error("Подключение уже выполняется. Дождитесь результата.");
  invalidateSessionRestore(wallet);
  updatingPersistentSessions.add(address);
  try {
    let pending = pendingTradingKeys.get(address);
    if (!pending) {
      const owner = await withdrawalOwner(wallet);
      if (owner.account.walletType !== WalletType.DEPOSIT_WALLET)
        throw Error(
          "Постоянный торговый доступ поддерживается только для Deposit Wallet.",
        );
      const key = generatePrivateKey();
      const { sessionKey } = await owner.authorizeSessionKey({
        address: privateKeyToAddress(key),
        scopes: [SessionKeyKnownScope.CLOB],
        idempotencyKey: crypto.randomUUID(),
      });
      if (epoch !== walletSessionEpoch())
        throw Error(
          "Сессия PolyDesk завершена. Отзовите созданное разрешение в Polymarket.",
        );
      pending = {
        key,
        session: sessionKey,
        ownerCredentials: owner.credentials,
      };
      pendingTradingKeys.set(address, pending);
    }
    const { key, session: sessionKey } = pending;
    const client = await createSecureClient({
      environment: polymarketEnvironment,
      wallet: wallet.tradingWalletAddress,
      signer: privateKey(key),
    });
    if (epoch !== walletSessionEpoch())
      throw Error(
        "Сессия PolyDesk завершена. Отзовите созданное разрешение в Polymarket.",
      );
    tradingClients.set(address, { client, session: sessionKey });
    const saved = await sessionRequest(wallet, "save", {
      key,
      credentials: client.credentials,
      ownerCredentials: pending.ownerCredentials,
    });
    if (epoch !== walletSessionEpoch()) return;
    tradingClients.set(address, {
      client,
      session: saved.session!,
      persistent: true,
    });
    pendingTradingKeys.delete(address);
    tradingSessionErrors.delete(address);
    notifyWalletSessions();
  } catch (error) {
    if (pendingTradingKeys.has(address)) {
      const message =
        "Разрешение создано, но постоянный доступ не сохранён. Нажмите «Сохранить доступ повторно»: новое разрешение MetaMask не потребуется. Не обновляйте страницу до сохранения.";
      tradingSessionErrors.set(address, message);
      notifyWalletSessions();
      throw Error(message);
    }
    throw error;
  } finally {
    if (epoch === walletSessionEpoch())
      updatingPersistentSessions.delete(address);
  }
}
export async function setupPersistentTrading(
  wallet: Wallet,
  relayerKey: string,
) {
  if (pendingTradingKeys.has(wallet.tradingWalletAddress.toLowerCase()))
    return authorizeTradingSession(wallet);
  const client = await setupAccount(wallet, relayerKey);
  if (client.account.walletType !== WalletType.DEPOSIT_WALLET) return;
  const approvals = await client.fetchTradingApprovalsState();
  if (!approvals.isFullyApproved) await client.setupTradingApprovals();
  await authorizeTradingSession(wallet);
}
export async function forgetTradingSession(wallet: Wallet) {
  const epoch = walletSessionEpoch();
  const address = wallet.tradingWalletAddress.toLowerCase();
  invalidateSessionRestore(wallet);
  updatingPersistentSessions.add(address);
  try {
    await sessionRequest(wallet, "forget");
    if (epoch !== walletSessionEpoch()) return;
    tradingClients.delete(address);
    pendingTradingKeys.delete(address);
    tradingSessionErrors.delete(address);
    notifyWalletSessions();
  } finally {
    if (epoch === walletSessionEpoch())
      updatingPersistentSessions.delete(address);
  }
}
export async function listTradingSessions(wallet: Wallet) {
  return (await ownerClient(wallet)).fetchSessionKeys();
}
export async function revokeTradingSession(wallet: Wallet, address: string) {
  await (
    await ownerClient(wallet)
  ).revokeSessionKey({ address, idempotencyKey: crypto.randomUUID() });
  const key = wallet.tradingWalletAddress.toLowerCase();
  if (
    tradingClients.get(key)?.session.address.toLowerCase() ===
    address.toLowerCase()
  )
    await forgetTradingSession(wallet);
  notifyWalletSessions();
}
export async function connectAccount(wallet?: string) {
  return connectInjectedWallet(wallet);
}
async function ownerClient(wallet: Wallet) {
  if (wallet.walletType !== "injected" || !wallet.signerAddress)
    throw Error(
      `Подключите «${wallet.name}» через расширение для подписи операций.`,
    );
  const { provider: injected } = await requireWalletAccount(
    wallet.signerAddress,
    true,
  );
  await ensurePolygon(injected);
  return (
    clients.get(wallet.tradingWalletAddress.toLowerCase()) ??
    authenticate(wallet.tradingWalletAddress, wallet.signerAddress)
  );
}
async function forWallet(wallet: Wallet) {
  let session = activeTradingSession(wallet.tradingWalletAddress);
  if (!session) {
    await restoreTradingSession(wallet);
    session = activeTradingSession(wallet.tradingWalletAddress);
    const error = tradingSessionErrors.get(
      wallet.tradingWalletAddress.toLowerCase(),
    );
    if (!session && error) throw Error(error);
  }
  if (session) return session.client;
  throw Error(
    `Для «${wallet.name}» не включён постоянный торговый доступ. Откройте «Схема счетов» и завершите настройку. Заявка не отправлена; MetaMask автоматически не открывается.`,
  );
}
async function requireReady(wallet: Wallet) {
  const response = await fetch(
    `/api/wallets/readiness?walletId=${encodeURIComponent(wallet.id)}`,
    { cache: "no-store", signal: AbortSignal.timeout(12000) },
  );
  const ready = await response.json();
  if (!response.ok || !ready.verified || !ready.deployed || !ready.approved)
    throw Error(
      ready.error ??
        `Завершите настройку и разрешения счёта «${wallet.name}» на странице «Кошельки».`,
    );
}
export async function connectQueueOwner(wallet: Wallet) {
  await requireReady(wallet);
  return ownerClient(wallet);
}
async function readWalletSnapshot(
  wallet: Wallet,
  authenticated = false,
  orderIds: string[] = [],
  operationId?: string,
  preferredClient?: SecureClient,
) {
  const candidates = preferredClient
    ? [preferredClient]
    : [
        ...new Set(
          [
            activeTradingSession(wallet.tradingWalletAddress)?.client,
            clients.get(wallet.tradingWalletAddress.toLowerCase()),
          ].filter((client): client is SecureClient => !!client),
        ),
      ];
  if (!candidates.length && authenticated)
    candidates.push(await forWallet(wallet));
  const readers: (SecureClient | undefined)[] = candidates.length
    ? candidates
    : [undefined];
  let failure: unknown;
  for (const client of readers) {
    try {
      const response = await fetch("/api/wallets/sync", {
        method: "POST",
        // The server may reconcile for 60s; do not start a duplicate read while it is still committing.
        signal: AbortSignal.timeout(65000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletId: wallet.id,
          orderIds: operationId
            ? orderIds
            : [
                ...new Set([...orderIds, ...pendingOrderReads(wallet.id)]),
              ].slice(0, 100),
          operationId,
          ...(client
            ? { credentials: client.credentials, signer: client.account.signer }
            : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error ?? "Не удалось обновить кошелёк.");
      if (Array.isArray(result.verifiedOrderIds))
        acknowledgeOrderReads(
          wallet.id,
          result.verifiedOrderIds.filter(
            (id: unknown): id is string => typeof id === "string",
          ),
        );
      return;
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}
// Collapse overlapping foreground/stream refreshes for one wallet, never order-specific reads.
const backgroundReads = new Map<string, Promise<void>>();
export function syncWallet(
  wallet: Wallet,
  authenticated = false,
  orderIds: string[] = [],
  operationId?: string,
  preferredClient?: SecureClient,
) {
  if (authenticated || orderIds.length || operationId)
    return readWalletSnapshot(
      wallet,
      authenticated,
      orderIds,
      operationId,
      preferredClient,
    );
  const key = `${walletSessionEpoch()}:${wallet.id}`;
  const previous = backgroundReads.get(key);
  if (previous) return previous;
  const pending = readWalletSnapshot(
    wallet,
    false,
    [],
    undefined,
    preferredClient,
  ).finally(() => {
    if (backgroundReads.get(key) === pending) backgroundReads.delete(key);
  });
  backgroundReads.set(key, pending);
  return pending;
}
export async function placeLiveOrders(
  state: State,
  request: OrderRequest,
  progress: (
    walletId: string,
    message: string,
    orderId?: string,
  ) => void = () => {},
  options: {
    backgroundVerification?: boolean;
    onVerified?: () => Promise<void>;
    canSubmit?: (walletId: string) => boolean;
  } = {},
) {
  const sessionEpoch = walletSessionEpoch();
  const saved = state.markets.find((m) => m.id === request.marketId);
  if (!saved || saved.source !== "polymarket")
    throw Error("Откройте рынок Polymarket.");
  const tokenId = saved.outcomes.find(
    (o) => o.id === request.outcomeId,
  )?.tokenId;
  if (!tokenId) throw Error("Откройте действующий рынок Polymarket.");
  // Independent read-only checks run together. All must pass before any order is sent.
  const [fresh, geoResponse, limitBook] = await Promise.all([
    fetch(
      `/api/markets?details=0&url=${encodeURIComponent(`https://polymarket.com/event/${saved.eventSlug ?? saved.slug}/${saved.slug}`)}`,
      { cache: "no-store", signal: AbortSignal.timeout(25000) },
    ),
    fetch("https://polymarket.com/api/geoblock", {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    }).catch(() => {
      throw Error(
        "Не удалось проверить доступность торговли в вашем регионе. Повторите позже.",
      );
    }),
    createPublicClient({ environment: polymarketEnvironment }).fetchOrderBook(
      {
        assetId: tokenId,
      },
      { signal: AbortSignal.timeout(12000), timeout: 12000, retries: 0 },
    ),
  ]);
  const catalog = await fresh.json();
  if (!fresh.ok)
    throw Error(catalog.error ?? "Не удалось проверить рынок перед заявкой.");
  const market = (catalog.markets as Market[]).find(
    (m) => m.id === request.marketId,
  );
  const outcome = market?.outcomes.find((o) => o.id === request.outcomeId);
  if (!market || market.source !== "polymarket" || !outcome?.tokenId)
    throw Error("Откройте действующий рынок Polymarket.");
  if (market.status !== "Open" || market.acceptingOrders === false)
    throw Error("Polymarket сейчас не принимает заявки на этот рынок.");
  if (
    saved.outcomes.find((o) => o.id === outcome.id)?.tokenId !== outcome.tokenId
  )
    throw Error(
      "Торговые идентификаторы рынка обновились. Откройте событие по ссылке заново и проверьте заявку: цена и сумма должны остаться вашими.",
    );
  const liveTokenId = outcome.tokenId;
  if (!request.allocations.length)
    throw Error("Выберите хотя бы один кошелёк.");
  if (!geoResponse.ok)
    throw Error(
      "Не удалось проверить доступность торговли в вашем регионе. Повторите позже.",
    );
  const geo = await geoResponse.json();
  if (typeof geo.blocked !== "boolean" || geo.blocked)
    throw Error(
      "Polymarket ограничивает торговлю для текущего местоположения. Заявки не отправлены.",
    );
  const results: {
    walletId: string;
    orderId?: string;
    error?: string;
    uncertain?: boolean;
  }[] = [];
  const levels = request.side === "Buy" ? limitBook.asks : limitBook.bids;
  const prices = levels
    .map((level) => Number(level.price))
    .filter((price) => price > 0 && price < 1);
  if (request.type === "Market" && !prices.length)
    throw Error(
      "В стакане нет встречных заявок. Выберите лимитную заявку или дождитесь ликвидности.",
    );
  const best =
    request.side === "Buy" ? Math.min(...prices) : Math.max(...prices);
  const protection =
    request.type === "Market"
      ? marketPriceBound(
          request.side === "Buy"
            ? Math.min(request.maxPrice, best * (1 + request.slippage / 100))
            : Math.max(request.maxPrice, best * (1 - request.slippage / 100)),
          limitBook.tickSize,
          request.side,
        )
      : undefined;
  if (
    request.type === "Limit" &&
    Number(queueLimit(String(request.limitPrice), limitBook.tickSize)) !==
      request.limitPrice
  )
    throw Error(
      `Цена должна соответствовать шагу рынка ${limitBook.tickSize}. Измените её в форме и проверьте заявку заново.`,
    );
  const seenWallets = new Set<string>();
  const allocations = request.allocations.map((allocation) => {
    const wallet = state.wallets.find((w) => w.id === allocation.walletId);
    if (!wallet || wallet.archived || !wallet.enabled)
      throw Error("Выберите активный кошелёк.");
    if (!Number.isFinite(allocation.amount) || allocation.amount <= 0)
      throw Error("Введите положительную сумму для каждого кошелька.");
    if (allocation.amount > state.settings.maxOrder)
      throw Error("Сумма превышает лимит одной заявки.");
    if (seenWallets.has(wallet.id))
      throw Error("Каждый кошелёк должен быть выбран только один раз.");
    seenWallets.add(wallet.id);
    return { allocation, wallet };
  });
  const verifications: (() => Promise<void>)[] = [];
  // Bound requests independently: venue acceptance must not wait for another account's indexing.
  async function parallel(items: (() => Promise<void>)[]) {
    let cursor = 0;
    await Promise.all(
      Array.from({ length: Math.min(4, items.length) }, async () => {
        while (cursor < items.length) {
          const index = cursor++;
          await items[index]();
        }
      }),
    );
  }
  await parallel(
    allocations.map(({ allocation, wallet }, index) => async () => {
      let posting = false,
        explicitlyRejected = false;
      try {
        if (sessionEpoch !== walletSessionEpoch())
          throw Error("Сеанс завершён. Новые заявки не отправлены.");
        if (options.canSubmit && !options.canSubmit(wallet.id))
          throw Error(
            "Торговля этим счётом приостановлена. Заявка не отправлена.",
          );
        const size =
          request.type === "Limit"
            ? request.side === "Buy"
              ? queueSize(
                  String(allocation.amount),
                  String(request.limitPrice),
                  Number(limitBook!.minOrderSize),
                ).size
              : String(allocation.amount)
            : undefined;
        if (
          request.type === "Limit" &&
          request.side === "Sell" &&
          (!/^\d+(\.\d{1,2})?$/.test(size!) ||
            Number(size) < Number(limitBook!.minOrderSize))
        )
          throw Error(
            `Укажите минимум ${limitBook!.minOrderSize} долей с точностью до 2 знаков.`,
          );
        const [, client] = await Promise.all([
          requireReady(wallet),
          forWallet(wallet),
        ]);
        if (
          request.side === "Buy" &&
          (await client.fetchClosedOnlyMode({
            signal: AbortSignal.timeout(12000),
            timeout: 12000,
            retries: 0,
          }))
        )
          throw Error(
            "Polymarket разрешает этому счёту только закрытие позиций.",
          );
        const orderType = request.tif === "FOK" ? OrderType.FOK : OrderType.FAK;
        if (sessionEpoch !== walletSessionEpoch())
          throw Error("Сеанс завершён. Новые заявки не отправлены.");
        if (options.canSubmit && !options.canSubmit(wallet.id))
          throw Error(
            "Торговля этим счётом приостановлена. Заявка не отправлена.",
          );
        progress(wallet.id, "Отправляем в Polymarket");
        posting = true;
        const response =
          request.type === "Limit"
            ? await client.placeLimitOrder({
                assetId: liveTokenId,
                side: request.side === "Buy" ? OrderSide.BUY : OrderSide.SELL,
                price: request.limitPrice,
                size: size!,
                ...(request.expires
                  ? {
                      expiration: Math.floor(
                        Date.parse(request.expires) / 1000,
                      ),
                    }
                  : {}),
              })
            : request.side === "Buy"
              ? await client.placeMarketOrder({
                  assetId: liveTokenId,
                  side: OrderSide.BUY,
                  amount: allocation.amount,
                  maxSpend: allocation.amount,
                  maxPrice: protection!,
                  orderType,
                })
              : await client.placeMarketOrder({
                  assetId: liveTokenId,
                  side: OrderSide.SELL,
                  shares: allocation.amount,
                  minPrice: protection!,
                  orderType,
                });
        if (!response.ok) {
          explicitlyRejected = true;
          throw Error(response.message);
        }
        rememberOrderRead(wallet.id, response.orderId);
        progress(
          wallet.id,
          "Принято Polymarket — проверяем исполнение",
          response.orderId,
        );
        const receipt = {
          walletId: wallet.id,
          orderId: response.orderId,
          error: undefined as string | undefined,
        };
        results[index] = receipt;
        // Persist a result only after the server independently reads it from the venue.
        verifications.push(async () => {
          try {
            if (sessionEpoch !== walletSessionEpoch()) return;
            await syncWallet(
              wallet,
              true,
              [response.orderId],
              request.id,
              client,
            );
            if (sessionEpoch === walletSessionEpoch())
              await options.onVerified?.();
          } catch {
            progress(
              wallet.id,
              "Статус уточняется — повторять заявку не нужно",
              response.orderId,
            );
            if (!options.backgroundVerification)
              receipt.error =
                "Polymarket принял заявку. Статус ещё обновляется — не отправляйте её повторно. Проверьте раздел «Заявки».";
          }
        });
      } catch (error) {
        const name = error instanceof Error ? error.name : "";
        const knownRejection =
          /^(SigningError|CancelledSigningError|UserInputError|RequestRejectedError|RateLimitError|InsufficientLiquidityError|TransactionFailedError)$/.test(
            name,
          );
        if (posting && !explicitlyRejected && !knownRejection) {
          const message =
            "Ответ Polymarket не получен. Не повторяйте заявку: проверьте её на Polymarket и обновите страницу перед повторной отправкой.";
          markUncertainTradeProgress(request.id, wallet.id, message);
          progress(wallet.id, message);
          results[index] = {
            walletId: wallet.id,
            error: message,
            uncertain: true,
          };
        } else {
          results[index] = {
            walletId: wallet.id,
            error:
              error instanceof Error ? error.message : "Заявка не отправлена.",
          };
        }
      }
    }),
  );
  if (options.backgroundVerification)
    void parallel(verifications).catch(() => {});
  else await parallel(verifications);
  if (!results.some((r) => r.orderId || r.uncertain))
    throw Error(
      results
        .map((r) => r.error)
        .filter(Boolean)
        .join(" "),
    );
  return results;
}
export async function cancelLiveOrders(state: State, ids: string[]) {
  for (const wallet of state.wallets) {
    const orderIds = state.orders
      .filter((o) => o.walletId === wallet.id && ids.includes(o.id) && o.active)
      .map((o) => o.id);
    if (!orderIds.length) continue;
    const client = await forWallet(wallet);
    const result = await client.cancelOrders({ orderIds });
    await syncWallet(wallet, true);
    if (Object.keys(result.notCanceled).length)
      throw Error(
        `Часть заявок «${wallet.name}» не отменена. Заявки другого торгового ключа отменяются владельцем на Polymarket. Обновите статус перед повтором. MetaMask автоматически не открывается.`,
      );
  }
}
export async function transferLive() {
  throw Error(
    "Для пополнения используйте расчёт официального моста на странице «Переводы». Вывод подтверждается на Polymarket.",
  );
}
