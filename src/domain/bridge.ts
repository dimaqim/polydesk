import { formatUnits, parseUnits } from "viem";
import { arbitrum, base, mainnet, polygon } from "viem/chains";
import { z } from "zod";
export function splitFundingAmount(total: string, count: number) {
  if (
    !/^\d{1,9}(\.\d{1,6})?$/.test(total) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100
  )
    throw Error(
      "Выберите счета и введите общую сумму с точностью до 6 знаков.",
    );
  const units = parseUnits(total, 6),
    each = units / BigInt(count),
    remainder = units % BigInt(count);
  if (each <= 0n)
    throw Error("Сумма слишком мала для выбранного числа счетов.");
  return Array.from({ length: count }, (_, i) =>
    formatUnits(each + (BigInt(i) < remainder ? 1n : 0n), 6),
  );
}
export const fundingNetworks = [
  {
    chain: polygon,
    token: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    symbol: "USDC",
  },
  {
    chain: mainnet,
    token: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    symbol: "USDC",
  },
  {
    chain: arbitrum,
    token: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    symbol: "USDC",
  },
  {
    chain: base,
    token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    symbol: "USDC",
  },
  {
    chain: polygon,
    token: "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174",
    symbol: "USDC.e",
  },
] as const;
export const fundingSourceSchema = z
  .object({
    address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
    chainId: z.number().int(),
    token: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  })
  .refine(
    (value) =>
      fundingNetworks.some(
        (network) =>
          network.chain.id === value.chainId &&
          network.token.toLowerCase() === value.token.toLowerCase(),
      ),
    "Выберите поддерживаемые сеть и токен Main.",
  );
export function fundingNetwork(chainId: number, token?: string) {
  const value = fundingNetworks.find(
    (n) =>
      n.chain.id === chainId &&
      (!token || n.token.toLowerCase() === token.toLowerCase()),
  );
  if (!value)
    throw Error("Выберите поддерживаемые сеть и токен USDC / USDC.e.");
  return value;
}
export const bridgeQuoteSchema = z.object({
  estInputUsd: z.number().finite().nonnegative(),
  estOutputUsd: z.number().finite().nonnegative(),
  estToTokenBaseUnit: z.string().regex(/^\d+$/),
  quoteId: z.string().min(1).max(300),
  estCheckoutTimeMs: z.number().nonnegative(),
  estFeeBreakdown: z
    .object({
      minReceived: z.number().nonnegative(),
      totalImpactUsd: z.number().nonnegative(),
    })
    .passthrough(),
});
type BridgeQuote = z.infer<typeof bridgeQuoteSchema>;
export interface BridgePlan {
  direction?: "Deposit" | "Withdrawal";
  recipient_address?: string;
  destination_chain_id?: number;
  destination_token_address?: string;
  relayer_id?: string | null;
  id: string;
  wallet_id: string;
  source_address: string;
  trading_address: string;
  bridge_address: string;
  chain_id: number;
  token_address: string;
  amount_base_units: string;
  quote: BridgeQuote;
  transaction_hash: string | null;
  status:
    | "Prepared"
    | "Authorizing"
    | "Submitted"
    | "SourceConfirmed"
    | "BridgeCompleted"
    | "Completed"
    | "Failed";
  created_at: string;
  updated_at: string;
}
export const bridgeStatusLabel = (status: BridgePlan["status"]) =>
  ({
    Prepared: "Ожидает отправки",
    Authorizing: "Ожидается подпись или подтверждение отправки",
    Submitted: "Транзакция отправлена",
    SourceConfirmed: "Отправка подтверждена, ожидаем мост",
    BridgeCompleted: "Мост завершил перевод",
    Completed: "Зачислено",
    Failed: "Транзакция отклонена",
  })[status];

/** Bridge confirmation is an intermediate stage, not destination settlement. */
export const bridgeIsFinal = (status: BridgePlan["status"]) =>
  status === "Completed" || status === "Failed";
export function bridgeNeedsVerification(plan: BridgePlan) {
  return (
    !bridgeIsFinal(plan.status) &&
    plan.status !== "Prepared" &&
    (plan.status !== "Authorizing" ||
      !!plan.transaction_hash ||
      !!plan.relayer_id)
  );
}
