"use client";
import { createWalletClient, custom, erc20Abi } from "viem";
import { polygon } from "viem/chains";
import { POLYMARKET_COLLATERAL } from "./contracts";
import {
  createSecureClient,
  OrderSide,
  OrderType,
  type SecureClient,
} from "@polymarket/client";
import { signerFrom } from "@polymarket/client/viem";
import type { FundingRequest, OrderRequest, State, Wallet } from "./types";
import {
  connectInjectedWallet,
  ensurePolygon,
  metamaskProvider,
} from "./injected-wallet";
const clients = new Map<string, SecureClient>();
async function authenticate(wallet?: string, expectedSigner?: string) {
  const injected = await metamaskProvider();
  const walletClient = createWalletClient({
    chain: polygon,
    transport: custom(injected),
  });
  const [account] = await walletClient.requestAddresses();
  if (!account) throw Error("Кошелёк не предоставил доступ к аккаунту.");
  if (expectedSigner && account.toLowerCase() !== expectedSigner.toLowerCase())
    throw Error(
      "Выберите в расширении аккаунт, который управляет этим кошельком.",
    );
  await ensurePolygon(injected);
  const signerClient = createWalletClient({
    account,
    chain: polygon,
    transport: custom(injected),
  });
  const client = await createSecureClient({
    signer: signerFrom(signerClient),
    // An omitted wallet must not trigger SDK deposit-wallet deployment.
    wallet: wallet ?? account,
  });
  clients.set(client.account.wallet.toLowerCase(), client);
  return client;
}
export async function connectAccount(wallet?: string) {
  return connectInjectedWallet(wallet);
}
async function forWallet(wallet: Wallet) {
  if (wallet.walletType !== "injected" || !wallet.signerAddress)
    throw Error(
      `Подключите «${wallet.name}» через расширение для подписи операций.`,
    );
  const injected = await metamaskProvider();
  const accounts = await injected.request({ method: "eth_accounts" });
  if (accounts[0]?.toLowerCase() !== wallet.signerAddress.toLowerCase())
    throw Error(
      "Выберите в MetaMask аккаунт, который управляет этим кошельком.",
    );
  await ensurePolygon(injected);
  return (
    clients.get(wallet.tradingWalletAddress.toLowerCase()) ??
    authenticate(wallet.tradingWalletAddress, wallet.signerAddress)
  );
}
export async function syncWallet(
  wallet: Wallet,
  authenticated = false,
  orderIds: string[] = [],
  operationId?: string,
) {
  const client = authenticated
    ? await forWallet(wallet)
    : clients.get(wallet.tradingWalletAddress.toLowerCase());
  const response = await fetch("/api/wallets/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      walletId: wallet.id,
      orderIds,
      operationId,
      ...(client
        ? { credentials: client.credentials, signer: client.account.signer }
        : {}),
    }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error ?? "Не удалось обновить кошелёк.");
}
export async function placeLiveOrders(state: State, request: OrderRequest) {
  const market = state.markets.find((m) => m.id === request.marketId);
  const outcome = market?.outcomes.find((o) => o.id === request.outcomeId);
  if (!market || market.source !== "polymarket" || !outcome?.tokenId)
    throw Error("Откройте действующий рынок Polymarket.");
  if (!request.allocations.length)
    throw Error("Выберите хотя бы один кошелёк.");
  const results: { walletId: string; orderId?: string; error?: string }[] = [];
  for (const allocation of request.allocations) {
    const wallet = state.wallets.find((w) => w.id === allocation.walletId);
    if (!wallet || !wallet.enabled) throw Error("Выберите активный кошелёк.");
    if (!Number.isFinite(allocation.amount) || allocation.amount <= 0)
      throw Error("Введите положительную сумму для каждого кошелька.");
    if (allocation.amount > state.settings.maxOrder)
      throw Error("Сумма превышает лимит одной заявки.");
    try {
      const client = await forWallet(wallet);
      const orderType = request.tif === "FOK" ? OrderType.FOK : OrderType.FAK;
      const response =
        request.type === "Limit"
          ? await client.placeLimitOrder({
              assetId: outcome.tokenId,
              side: request.side === "Buy" ? OrderSide.BUY : OrderSide.SELL,
              price: request.limitPrice,
              size:
                request.side === "Buy"
                  ? allocation.amount / request.limitPrice
                  : allocation.amount,
              ...(request.expires
                ? { expiration: Math.floor(Date.parse(request.expires) / 1000) }
                : {}),
            })
          : request.side === "Buy"
            ? await client.placeMarketOrder({
                assetId: outcome.tokenId,
                side: OrderSide.BUY,
                amount: allocation.amount,
                maxSpend: allocation.amount,
                maxPrice: Math.min(
                  request.maxPrice,
                  outcome.price * (1 + request.slippage / 100),
                ),
                orderType,
              })
            : await client.placeMarketOrder({
                assetId: outcome.tokenId,
                side: OrderSide.SELL,
                shares: allocation.amount,
                minPrice: Math.max(
                  request.maxPrice,
                  outcome.price * (1 - request.slippage / 100),
                ),
                orderType,
              });
      if (!response.ok) throw Error(response.message);
      results.push({ walletId: wallet.id, orderId: response.orderId });
      // Persist a result only after the server independently reads it from the venue.
      await syncWallet(wallet, true, [response.orderId], request.id);
    } catch (error) {
      results.push({
        walletId: wallet.id,
        error: error instanceof Error ? error.message : "Заявка не отправлена.",
      });
    }
  }
  if (!results.some((r) => r.orderId))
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
    await client.cancelOrders({ orderIds });
    await syncWallet(wallet, true);
  }
}
export async function fundingSource() {
  const walletClient = createWalletClient({
    chain: polygon,
    transport: custom(await metamaskProvider()),
  });
  const [address] = await walletClient.requestAddresses();
  if (!address) throw Error("Не удалось получить адрес отправителя.");
  const response = await fetch(
    `/api/wallets/source?address=${encodeURIComponent(address)}`,
    { cache: "no-store" },
  );
  const result = await response.json();
  if (!response.ok) throw Error(result.error ?? "Не удалось получить баланс.");
  return { address, balance: result.balance as number };
}
export async function transferLive(state: State, request: FundingRequest) {
  const walletClient = createWalletClient({
    chain: polygon,
    transport: custom(await metamaskProvider()),
  });
  const [account] = await walletClient.requestAddresses();
  if (!account) throw Error("Подключите кошелёк отправителя.");
  if (!request.allocations.length)
    throw Error("Выберите хотя бы один кошелёк.");
  for (const allocation of request.allocations) {
    const wallet = state.wallets.find((w) => w.id === allocation.walletId);
    if (
      !wallet ||
      !Number.isFinite(allocation.amount) ||
      allocation.amount <= 0
    )
      throw Error("Проверьте кошельки и суммы перевода.");
    let transactionHash: string;
    if (request.direction === "Deposit") {
      if (account.toLowerCase() === wallet.tradingWalletAddress.toLowerCase())
        throw Error("Кошельки отправителя и получателя совпадают.");
      await walletClient.switchChain({ id: 137 });
      transactionHash = await walletClient.writeContract({
        account,
        address: POLYMARKET_COLLATERAL,
        abi: erc20Abi,
        functionName: "transfer",
        args: [
          wallet.tradingWalletAddress as `0x${string}`,
          BigInt(Math.round(allocation.amount * 1e6)),
        ],
      });
    } else {
      const source = await forWallet(wallet);
      const handle = await source.transferErc20({
        amount: BigInt(Math.round(allocation.amount * 1e6)),
        recipientAddress: account,
        tokenAddress: POLYMARKET_COLLATERAL,
      });
      transactionHash = (await handle.wait()).transactionHash;
    }
    const response = await fetch("/api/wallets/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        walletId: wallet.id,
        transactionHash,
        direction: request.direction,
        batchId: request.id,
      }),
    });
    if (!response.ok)
      throw Error(
        "Транзакция отправлена. Дождитесь подтверждения и обновите кошелёк перед повторной отправкой.",
      );
    await syncWallet(wallet);
  }
}
export function clearWalletSessions() {
  clients.clear();
}
