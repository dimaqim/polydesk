"use client";
import {
  createPublicClient,
  createWalletClient,
  custom,
  erc20Abi,
  formatUnits,
  http,
  type Address,
} from "viem";
import { fundingNetwork, type BridgePlan } from "./bridge";
import { metamaskProvider, walletError } from "./injected-wallet";
import type { Wallet } from "./types";
export async function connectFundingSource(chainId: number, token?: string) {
  const provider = await metamaskProvider();
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  if (!accounts[0]) throw Error("Выберите Main в MetaMask.");
  return readFundingSource(accounts[0], chainId, token);
}
export async function readFundingSource(
  address: string,
  chainId: number,
  token?: string,
  signal?: AbortSignal,
) {
  const response = await fetch(
    `/api/wallets/source?address=${address}&chainId=${chainId}${token ? `&token=${encodeURIComponent(token)}` : ""}`,
    { cache: "no-store", signal },
  );
  const body = await response.json();
  if (!response.ok) throw Error(body.error);
  return body as {
    address: string;
    balance: number;
    nativeBalance: string;
    nativeSymbol: string;
    chainId: number;
    token: string;
    symbol: string;
  };
}
export async function sendDepositBatch(
  plans: BridgePlan[],
  onSent: (plan: BridgePlan) => void,
) {
  const pending = plans.filter(
    (p) =>
      (!p.direction || p.direction === "Deposit") &&
      p.status === "Prepared" &&
      !p.transaction_hash &&
      !pendingBridgeHashes()[p.id],
  );
  if (!pending.length)
    throw Error("Нет подготовленных переводов для отправки.");
  const first = pending[0];
  if (
    pending.some(
      (p) =>
        p.chain_id !== first.chain_id ||
        p.source_address.toLowerCase() !== first.source_address.toLowerCase() ||
        p.token_address.toLowerCase() !== first.token_address.toLowerCase(),
    )
  )
    throw Error("Для общей отправки выберите одну сеть и один Main.");
  const network = fundingNetwork(first.chain_id, first.token_address),
    rpc = createPublicClient({
      chain: network.chain,
      transport: http(undefined, { timeout: 12000, retryCount: 1 }),
    });
  const [cash, native, price] = await Promise.all([
    rpc.readContract({
      address: network.token,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [first.source_address as Address],
    }),
    rpc.getBalance({ address: first.source_address as Address }),
    rpc.getGasPrice(),
  ]);
  if (pending.reduce((n, p) => n + BigInt(p.amount_base_units), 0n) > cash)
    throw Error(
      `На Main недостаточно ${network.symbol} для всех выбранных переводов. Ничего не отправлено.`,
    );
  const gas = await Promise.all(
    pending.map((p) =>
      rpc.estimateContractGas({
        account: first.source_address as Address,
        address: network.token,
        abi: erc20Abi,
        functionName: "transfer",
        args: [p.bridge_address as Address, BigInt(p.amount_base_units)],
      }),
    ),
  );
  if (native < (gas.reduce((n, g) => n + g, 0n) * price * 120n) / 100n)
    throw Error(
      `На Main не хватает ${network.chain.nativeCurrency.symbol} на комиссии всех переводов. Ничего не отправлено.`,
    );
  let sent = 0;
  for (const p of pending) {
    try {
      const result = await sendBridgeDeposit(p);
      onSent(result.plan);
      sent++;
    } catch (e) {
      throw Error(
        `Отправка остановлена после ${sent} из ${pending.length} переводов. ${walletError(e)} Проверьте журнал перед повторной отправкой.`,
      );
    }
  }
  return sent;
}
export async function bridgeAction(body: unknown) {
  const r = await fetch("/api/bridge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
  return result as {
    plan: BridgePlan;
    bridgeStatus?: {
      transactions?: {
        status: string;
        fromAmountBaseUnit: string;
        fromChainId: string;
        txHash?: string;
      }[];
    };
  };
}
const receiptMemory: Record<string, string> = {};
const relayerMemory: Record<string, string> = {};
export function pendingRelayerIds(): Record<string, string> {
  try {
    return {
      ...JSON.parse(sessionStorage.getItem("polydesk-bridge-relayers") ?? "{}"),
      ...relayerMemory,
    };
  } catch {
    return { ...relayerMemory };
  }
}
function saveRelayer(id: string, transactionId: string) {
  relayerMemory[id] = transactionId;
  try {
    sessionStorage.setItem(
      "polydesk-bridge-relayers",
      JSON.stringify({ ...pendingRelayerIds(), [id]: transactionId }),
    );
  } catch {
    /* Public receipt stays in memory. */
  }
}
export function pendingBridgeHashes(): Record<string, string> {
  try {
    return {
      ...JSON.parse(sessionStorage.getItem("polydesk-bridge-receipts") ?? "{}"),
      ...receiptMemory,
    };
  } catch {
    return { ...receiptMemory };
  }
}
function saveHash(id: string, hash: string) {
  receiptMemory[id] = hash;
  try {
    sessionStorage.setItem(
      "polydesk-bridge-receipts",
      JSON.stringify({ ...pendingBridgeHashes(), [id]: hash }),
    );
  } catch {
    /* Keep the hash in tab memory and still register it on the server. */
  }
}
const sending = new Set<string>();
export async function sendBridgeDeposit(plan: BridgePlan) {
  if (plan.direction === "Withdrawal")
    throw Error("Для этого маршрута нужна подпись владельца торгового счёта.");
  const known = plan.transaction_hash ?? pendingBridgeHashes()[plan.id];
  if (known)
    return bridgeAction({ action: "submitted", id: plan.id, hash: known });
  if (sending.has(plan.id))
    throw Error("Для этого перевода уже открыт запрос MetaMask.");
  if (plan.status !== "Prepared")
    throw Error("Перевод уже отправлен. Обновите его статус.");
  if (Date.now() - Date.parse(plan.created_at) > 120000)
    throw Error(
      "Расчёт устарел. Подготовьте новый маршрут и проверьте комиссию ещё раз.",
    );
  sending.add(plan.id);
  try {
    const provider = await metamaskProvider();
    const accounts = await provider.request({ method: "eth_accounts" });
    if (
      !accounts.some(
        (a) => a.toLowerCase() === plan.source_address.toLowerCase(),
      )
    )
      throw Error(
        "Выберите в MetaMask тот же Main, который указан в расчёте перевода.",
      );
    const network = fundingNetwork(plan.chain_id, plan.token_address);
    const chainHex = `0x${plan.chain_id.toString(16)}`;
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: chainHex }],
      });
    } catch (error) {
      if ((error as { code?: number }).code !== 4902) throw error;
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: chainHex,
            chainName: network.chain.name,
            nativeCurrency: network.chain.nativeCurrency,
            rpcUrls: [...network.chain.rpcUrls.default.http],
            blockExplorerUrls: [network.chain.blockExplorers.default.url],
          },
        ],
      });
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: chainHex }],
      });
    }
    const wallet = createWalletClient({
      chain: network.chain,
      transport: custom(provider),
      account: plan.source_address as Address,
    });
    const rpc = createPublicClient({
      chain: network.chain,
      transport: http(undefined, { timeout: 12000, retryCount: 1 }),
    });
    const transfer = {
      account: plan.source_address as Address,
      address: network.token,
      abi: erc20Abi,
      functionName: "transfer" as const,
      args: [
        plan.bridge_address as Address,
        BigInt(plan.amount_base_units),
      ] as const,
    };
    const [balance, native, gasPrice] = await Promise.all([
      rpc.readContract({
        address: network.token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [plan.source_address as Address],
      }),
      rpc.getBalance({ address: plan.source_address as Address }),
      rpc.getGasPrice(),
    ]);
    if (balance < BigInt(plan.amount_base_units))
      throw Error(`В выбранной сети на Main недостаточно ${network.symbol}.`);
    const gas = await rpc.estimateContractGas(transfer);
    if (native < (gas * gasPrice * 120n) / 100n)
      throw Error(
        `На Main не хватает ${network.chain.nativeCurrency.symbol} для комиссии сети. ${network.symbol}: ${formatUnits(balance, 6)}.`,
      );
    // A direct token transfer needs no token spending approval. MetaMask shows exact network/token/recipient.
    const current = await provider.request({ method: "eth_accounts" });
    if (
      !current.some(
        (a) => a.toLowerCase() === plan.source_address.toLowerCase(),
      )
    )
      throw Error(
        "Аккаунт MetaMask изменился. Верните Main и повторите действие.",
      );
    if (Date.now() - Date.parse(plan.created_at) > 120000)
      throw Error(
        "Расчёт устарел во время подключения кошелька. Рассчитайте перевод заново.",
      );
    if (
      Number(await provider.request({ method: "eth_chainId" })) !==
      plan.chain_id
    )
      throw Error(
        "Сеть MetaMask изменилась. Выберите сеть из расчёта и повторите действие.",
      );
    await bridgeAction({ action: "authorize", id: plan.id });
    let hash: `0x${string}`;
    try {
      hash = await wallet.writeContract(transfer);
    } catch (error) {
      if (isRejectedSignature(error)) {
        await bridgeAction({ action: "cancel", id: plan.id }).catch(() => {});
      }
      throw error;
    }
    saveHash(plan.id, hash);
    try {
      return await bridgeAction({ action: "submitted", id: plan.id, hash });
    } catch {
      throw Error(
        `Транзакция ${hash} отправлена. Не отправляйте повторно: обновите журнал, хеш сохранён в этой вкладке.`,
      );
    }
  } finally {
    sending.delete(plan.id);
  }
}
function isRejectedSignature(error: unknown) {
  let e = error;
  for (let i = 0; i < 6 && e && typeof e === "object"; i++) {
    const item = e as { code?: number; name?: string; cause?: unknown };
    if (
      item.code === 4001 ||
      item.name === "CancelledSigningError" ||
      item.name === "UserRejectedRequestError"
    )
      return true;
    e = item.cause;
  }
  return false;
}
export async function sendBridgeWithdrawal(plan: BridgePlan, wallet: Wallet) {
  if (
    plan.direction !== "Withdrawal" ||
    wallet.id !== plan.wallet_id ||
    wallet.tradingWalletAddress.toLowerCase() !==
      plan.trading_address.toLowerCase()
  )
    throw Error("Выберите торговый счёт, указанный в расчёте вывода.");
  const hash = plan.transaction_hash ?? pendingBridgeHashes()[plan.id],
    relay = plan.relayer_id ?? pendingRelayerIds()[plan.id];
  if (hash || relay)
    return bridgeAction({
      action: "submitted",
      id: plan.id,
      ...(hash ? { hash } : {}),
      ...(relay ? { relayerId: relay } : {}),
    });
  if (sending.has(plan.id) || plan.status !== "Prepared")
    throw Error(
      "Вывод уже ожидает подписи или отправлен. Проверьте статус; не отправляйте повторно.",
    );
  if (Date.now() - Date.parse(plan.created_at) > 120000)
    throw Error("Расчёт устарел. Рассчитайте вывод ещё раз.");
  sending.add(plan.id);
  try {
    // CLOB session keys cannot enter this path. An owner client with a Relayer key is required.
    const { withdrawalOwner, syncWallet } = await import("./live-wallet");
    const owner = await withdrawalOwner(wallet);
    // Fetch external/open venue orders before the server rechecks free collateral.
    await syncWallet(wallet, true);
    const { plan: authorized } = await bridgeAction({
      action: "authorize",
      id: plan.id,
    });
    if (
      authorized.direction !== "Withdrawal" ||
      authorized.recipient_address?.toLowerCase() !==
        plan.recipient_address?.toLowerCase() ||
      authorized.amount_base_units !== plan.amount_base_units
    )
      throw Error("Параметры вывода изменились. Средства не отправлены.");
    let handle;
    try {
      handle = await owner.transferErc20({
        amount: BigInt(authorized.amount_base_units),
        recipientAddress: authorized.bridge_address,
        tokenAddress: authorized.token_address,
        metadata: `PolyDesk withdrawal ${plan.id} to ${authorized.recipient_address}`,
      });
    } catch (error) {
      if (isRejectedSignature(error))
        await bridgeAction({ action: "cancel", id: plan.id }).catch(() => {});
      throw error;
    }
    if (handle.transactionId) saveRelayer(plan.id, handle.transactionId);
    if (handle.transactionHash) saveHash(plan.id, handle.transactionHash);
    if (handle.transactionId || handle.transactionHash) {
      try {
        return await bridgeAction({
          action: "submitted",
          id: plan.id,
          ...(handle.transactionHash ? { hash: handle.transactionHash } : {}),
          ...(handle.transactionId ? { relayerId: handle.transactionId } : {}),
        });
      } catch {
        throw Error(
          `Вывод принят Relayer. Не отправляйте повторно; обновите журнал. Идентификатор: ${handle.transactionId ?? handle.transactionHash}.`,
        );
      }
    }
    // SDK handles normally expose a public transaction ID immediately; keep fail-closed on ambiguity.
    throw Error(
      "Вывод передан кошельку, но идентификатор пока не получен. Проверьте историю MetaMask/Polymarket; повторная отправка заблокирована.",
    );
  } finally {
    sending.delete(plan.id);
  }
}

export async function sendWithdrawalBatch(
  plans: BridgePlan[],
  wallets: Wallet[],
  onSent: (plan: BridgePlan) => void,
) {
  const pending = plans.filter(
    (p) =>
      p.direction === "Withdrawal" &&
      p.status === "Prepared" &&
      !p.transaction_hash &&
      !pendingBridgeHashes()[p.id] &&
      !pendingRelayerIds()[p.id],
  );
  if (!pending.length) throw Error("Нет подготовленных выводов для отправки.");
  const first = pending[0];
  if (
    pending.some(
      (p) =>
        p.recipient_address?.toLowerCase() !==
          first.recipient_address?.toLowerCase() ||
        p.destination_chain_id !== first.destination_chain_id,
    )
  )
    throw Error("Для общего вывода выберите один Main и одну сеть получения.");
  let sent = 0;
  for (const plan of pending) {
    try {
      const wallet = wallets.find((w) => w.id === plan.wallet_id);
      if (!wallet) throw Error("Торговый счёт не найден.");
      const result = await sendBridgeWithdrawal(plan, wallet);
      onSent(result.plan);
      sent++;
    } catch (e) {
      throw Error(
        `Вывод остановлен после ${sent} из ${pending.length} счетов. ${walletError(e)} Проверьте журнал перед повторной отправкой.`,
      );
    }
  }
  return sent;
}
