import {
  decodeEventLog,
  formatUnits,
  parseAbiItem,
  type TransactionReceipt,
} from "viem";
import type { Order } from "./types";

// Official Polygon CTF Exchange V2 contracts and ITrading.OrderFilled ABI.
// https://docs.polymarket.com/resources/contracts
// https://github.com/Polymarket/ctf-exchange-v2/blob/main/src/exchange/interfaces/ITrading.sol
export const ctfExchanges = new Set([
  "0xe111180000d2663c0091e4f400237545b87b996b",
  "0xe2222d279d744050d28e00520010520000310f59",
]);
export const settledOrderAbi = [
  parseAbiItem(
    "event OrderFilled(bytes32 indexed orderHash, address indexed maker, address indexed taker, uint8 side, uint256 tokenId, uint256 makerAmountFilled, uint256 takerAmountFilled, uint256 fee, bytes32 builder, bytes32 metadata)",
  ),
];

/** Reconcile only exact stored orders, using successful canonical exchange receipts. */
export function reconcileSettledOrder(
  order: Order,
  wallet: string,
  assetId: string,
  receipts: { receipt: TransactionReceipt; time: string }[],
): Order | undefined {
  if (!/^0x[0-9a-fA-F]{64}$/.test(order.id)) return;
  const fills = new Map(
    order.fills
      .filter((fill) => /^0x[0-9a-fA-F]{64}:\d+$/.test(fill.id))
      .map((fill) => [fill.id, fill]),
  );
  let found = false;
  for (const { receipt, time } of receipts) {
    if (receipt.status !== "success" || !Number.isFinite(Date.parse(time)))
      continue;
    for (const log of receipt.logs) {
      if (log.removed || !ctfExchanges.has(log.address.toLowerCase())) continue;
      try {
        const { args } = decodeEventLog({
          abi: settledOrderAbi,
          data: log.data,
          topics: log.topics,
        });
        if (
          args.orderHash.toLowerCase() !== order.id.toLowerCase() ||
          args.maker.toLowerCase() !== wallet.toLowerCase() ||
          String(args.tokenId) !== assetId ||
          args.side !== (order.side === "Buy" ? 0 : 1)
        )
          continue;
        const shares =
          order.side === "Buy"
            ? args.takerAmountFilled
            : args.makerAmountFilled;
        const collateral =
          order.side === "Buy"
            ? args.makerAmountFilled
            : args.takerAmountFilled;
        if (shares <= 0n || collateral <= 0n) continue;
        const quantity = Number(formatUnits(shares, 6));
        const price = Number(formatUnits(collateral, 6)) / quantity;
        if (!Number.isFinite(price) || price <= 0 || price > 1) continue;
        const id = `${receipt.transactionHash}:${log.logIndex}`;
        fills.set(id, {
          id,
          orderId: order.id,
          walletId: order.walletId,
          quantity,
          price,
          fee: Number(formatUnits(args.fee, 6)),
          time,
        });
        found = true;
      } catch {
        /* Unrelated logs cannot authorize a financial update. */
      }
    }
  }
  if (!found) return;
  const values = [...fills.values()];
  const filled = values.reduce((sum, fill) => sum + fill.quantity, 0);
  // A bounded recent-trades scan is not proof of missing historical fills.
  if (filled + 0.000001 < order.filled || filled > order.quantity + 0.000001)
    return;
  const remaining = Math.max(0, order.quantity - filled);
  const complete = remaining <= 0.000001;
  return {
    ...order,
    filled,
    remaining: complete ? 0 : remaining,
    status: complete ? "Filled" : order.active ? "Partial" : order.status,
    active: complete ? false : order.active,
    averagePrice:
      values.reduce((sum, fill) => sum + fill.price * fill.quantity, 0) /
      filled,
    fee: values.reduce((sum, fill) => sum + fill.fee, 0),
    fills: values,
  };
}
