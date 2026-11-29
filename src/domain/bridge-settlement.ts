import { decodeEventLog, erc20Abi, type Hex } from "viem";
import type { BridgePlan } from "./bridge";
import { POLYMARKET_COLLATERAL } from "./contracts";
export function transferredAmount(
  logs: readonly { address: string; data: Hex; topics: readonly Hex[] }[],
  token: string,
  to: string,
  from?: string,
) {
  let amount = 0n;
  for (const log of logs) {
    if (log.address.toLowerCase() !== token.toLowerCase()) continue;
    try {
      const e = decodeEventLog({
        abi: erc20Abi,
        eventName: "Transfer",
        data: log.data,
        topics: log.topics as [Hex, ...Hex[]],
      });
      if (
        e.args.to.toLowerCase() === to.toLowerCase() &&
        (!from || e.args.from.toLowerCase() === from.toLowerCase())
      )
        amount += e.args.value;
    } catch {
      /* Other events carry no transfer proof. */
    }
  }
  return amount;
}
type Report = {
  fromChainId: string | number;
  fromTokenAddress: string;
  fromAmountBaseUnit: string;
  toChainId?: string | number;
  toTokenAddress?: string;
  status: string;
  txHash?: string;
  createdTimeMs?: number;
};
export function settlementReport(
  plan: BridgePlan,
  t: Report,
): "source-reported" | "destination-candidate" | null {
  if (
    t.status !== "COMPLETED" ||
    Number(t.fromChainId) !== plan.chain_id ||
    t.fromTokenAddress.toLowerCase() !== plan.token_address.toLowerCase() ||
    t.fromAmountBaseUnit !== plan.amount_base_units
  )
    return null;
  if (
    t.toChainId !== undefined &&
    Number(t.toChainId) !== (plan.destination_chain_id ?? 137)
  )
    return null;
  if (
    t.toTokenAddress &&
    t.toTokenAddress.toLowerCase() !==
      (plan.destination_token_address ?? POLYMARKET_COLLATERAL).toLowerCase()
  ) {
    // The bridge may report its USDC/USDC.e hop before the collateral onramp.
    // This is only a candidate: the route still verifies the actual pUSD logs.
    const wrappedDeposit =
      (plan.direction ?? "Deposit") === "Deposit" &&
      plan.chain_id === 137 &&
      (plan.destination_chain_id ?? 137) === 137 &&
      (
        plan.destination_token_address ?? POLYMARKET_COLLATERAL
      ).toLowerCase() === POLYMARKET_COLLATERAL.toLowerCase() &&
      t.toTokenAddress.toLowerCase() === plan.token_address.toLowerCase() &&
      [
        "0x2791bca1f2de4661ed88a30c99a7a9449aa84174",
        "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359",
      ].includes(plan.token_address.toLowerCase()) &&
      !!t.txHash &&
      t.txHash.toLowerCase() !== plan.transaction_hash?.toLowerCase();
    if (!wrappedDeposit) return null;
  }
  if (
    t.txHash?.toLowerCase() === plan.transaction_hash?.toLowerCase() &&
    t.txHash
  )
    return "source-reported";
  if (
    !t.txHash ||
    !/^0x[0-9a-fA-F]{64}$/.test(t.txHash) ||
    !t.createdTimeMs ||
    t.createdTimeMs < Date.parse(plan.created_at) - 30000
  )
    return null;
  return "destination-candidate";
}
