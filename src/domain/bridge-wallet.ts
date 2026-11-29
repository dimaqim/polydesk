"use client";
import {
  createWalletClient,
  createPublicClient,
  custom,
  http,
  erc20Abi,
  formatUnits,
  type Address,
} from "viem";
import { metamaskProvider } from "./injected-wallet";
import { fundingNetwork, type BridgePlan } from "./bridge";
export async function connectFundingSource(chainId: number) {
  const provider = await metamaskProvider();
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  if (!accounts[0]) throw Error("Выберите Main в MetaMask.");
  const response = await fetch(
    `/api/wallets/source?address=${accounts[0]}&chainId=${chainId}`,
    { cache: "no-store" },
  );
  const body = await response.json();
  if (!response.ok) throw Error(body.error);
  return body as {
    address: string;
    balance: number;
    nativeBalance: string;
    nativeSymbol: string;
    chainId: number;
  };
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
    if (accounts[0]?.toLowerCase() !== plan.source_address.toLowerCase())
      throw Error(
        "Выберите в MetaMask тот же Main, который указан в расчёте перевода.",
      );
    const network = fundingNetwork(plan.chain_id);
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
    const [balance, native, gas, gasPrice] = await Promise.all([
      rpc.readContract({
        address: network.token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [plan.source_address as Address],
      }),
      rpc.getBalance({ address: plan.source_address as Address }),
      rpc.estimateContractGas(transfer),
      rpc.getGasPrice(),
    ]);
    if (balance < BigInt(plan.amount_base_units))
      throw Error("В выбранной сети на Main недостаточно USDC.");
    if (native < (gas * gasPrice * 120n) / 100n)
      throw Error(
        `На Main не хватает ${network.chain.nativeCurrency.symbol} для комиссии сети. USDC: ${formatUnits(balance, 6)}.`,
      );
    // A direct token transfer needs no token spending approval. MetaMask shows exact network/token/recipient.
    const hash = await wallet.writeContract(transfer);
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
