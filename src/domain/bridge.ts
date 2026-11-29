import { arbitrum, base, mainnet, polygon } from "viem/chains";
import { z } from "zod";
export const fundingNetworks = [
  { chain: polygon, token: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359" },
  { chain: mainnet, token: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48" },
  { chain: arbitrum, token: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831" },
  { chain: base, token: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" },
] as const;
export function fundingNetwork(chainId: number) {
  const value = fundingNetworks.find((n) => n.chain.id === chainId);
  if (!value) throw Error("Выберите поддерживаемую сеть USDC.");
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
export type BridgeQuote = z.infer<typeof bridgeQuoteSchema>;
export interface BridgePlan {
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
  status: "Prepared" | "Submitted" | "SourceConfirmed" | "Completed" | "Failed";
  created_at: string;
  updated_at: string;
}
export const bridgeStatusLabel = (status: BridgePlan["status"]) =>
  ({
    Prepared: "Ожидает отправки",
    Submitted: "Транзакция отправлена",
    SourceConfirmed: "Отправка подтверждена · ожидаем мост",
    Completed: "Зачислено",
    Failed: "Транзакция отклонена",
  })[status];
