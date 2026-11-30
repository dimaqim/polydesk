import { expect, it } from "vitest";
import {
  encodeAbiParameters,
  encodeEventTopics,
  zeroAddress,
  zeroHash,
  type TransactionReceipt,
} from "viem";
import {
  reconcileSettledOrder,
  settledOrderAbi,
} from "../src/domain/settled-order";
import type { Order } from "../src/domain/types";
const wallet = "0xfe3717b3e9e6805d49c1ce040e27ebaad5f7c580";
const hash =
  "0x6837bc3735993edc8669b75093f59801bf7b2d50257ec08fdd06e1663ece5664";
const tx = "0x6ea37341f281374395ab895cd5ef4b23509ff61f86df27473f39cb0e3760d157";
const time = "2026-11-30T00:22:00Z";
const order = {
  id: hash,
  walletId: "wallet",
  batchId: "batch",
  marketId: "market",
  outcomeId: "outcome",
  type: "Limit",
  tif: "GTC",
  feeBps: 0,
  history: [],
  source: "Polymarket",
  side: "Buy",
  price: 0.8,
  quantity: 6.25,
  filled: 0,
  remaining: 6.25,
  status: "Open",
  active: true,
  averagePrice: 0,
  fee: 0,
  fills: [],
  created: "2026-11-30T00:12:00Z",
} satisfies Order;
function evidence(shares = 6250000n, cash = 5000000n) {
  const receipt = {
    status: "success",
    transactionHash: tx,
    logs: [
      {
        address: "0xe111180000d2663c0091e4f400237545b87b996b",
        logIndex: 1,
        removed: false,
        topics: encodeEventTopics({
          abi: settledOrderAbi,
          eventName: "OrderFilled",
          args: { orderHash: hash, maker: wallet, taker: zeroAddress },
        }),
        data: encodeAbiParameters(
          [
            { type: "uint8" },
            { type: "uint256" },
            { type: "uint256" },
            { type: "uint256" },
            { type: "uint256" },
            { type: "bytes32" },
            { type: "bytes32" },
          ],
          [0, 123n, cash, shares, 0n, zeroHash, zeroHash],
        ),
      },
    ],
  } as unknown as TransactionReceipt;
  return { receipt, time };
}
it("restores the exact settled 6.25-share order and its 80 cent fill independently of API keys", () => {
  const recovered = reconcileSettledOrder(order, wallet, "123", [evidence()]);
  expect(recovered).toMatchObject({
    status: "Filled",
    filled: 6.25,
    remaining: 0,
    active: false,
    averagePrice: 0.8,
  });
  expect(recovered?.fills[0].time).toBe(time);
});
it("rejects another wallet, asset, order, contract, failed receipt or removed log", () => {
  expect(
    reconcileSettledOrder(order, zeroAddress, "123", [evidence()]),
  ).toBeUndefined();
  expect(
    reconcileSettledOrder(order, wallet, "456", [evidence()]),
  ).toBeUndefined();
  expect(
    reconcileSettledOrder({ ...order, id: zeroHash }, wallet, "123", [
      evidence(),
    ]),
  ).toBeUndefined();
  for (const mutate of [
    (r: TransactionReceipt) => {
      r.status = "reverted";
    },
    (r: TransactionReceipt) => {
      r.logs[0].address = zeroAddress;
    },
    (r: TransactionReceipt) => {
      r.logs[0].removed = true;
    },
  ]) {
    const sample = evidence();
    mutate(sample.receipt);
    expect(
      reconcileSettledOrder(order, wallet, "123", [sample]),
    ).toBeUndefined();
  }
});
it("deduplicates receipts and never reports a partial fill as full", () => {
  const partial = evidence(3000000n, 2400000n);
  const recovered = reconcileSettledOrder(order, wallet, "123", [
    partial,
    partial,
  ]);
  expect(recovered).toMatchObject({
    status: "Partial",
    filled: 3,
    remaining: 3.25,
    active: true,
  });
});
it("does not regress previously verified fills when the recent-trades window is incomplete", () => {
  expect(
    reconcileSettledOrder({ ...order, filled: 5 }, wallet, "123", [
      evidence(3000000n, 2400000n),
    ]),
  ).toBeUndefined();
  expect(
    reconcileSettledOrder(order, wallet, "123", [evidence(7000000n, 5600000n)]),
  ).toBeUndefined();
});
