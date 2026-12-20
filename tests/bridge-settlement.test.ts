import { describe, it, expect } from "vitest";
import {
  encodeAbiParameters,
  encodeEventTopics,
  erc20Abi,
  type Address,
  type Hex,
} from "viem";
import {
  transferredAmount,
  settlementReport,
} from "../src/domain/bridge-settlement";
import { POLYMARKET_COLLATERAL } from "../src/domain/contracts";
import { bridgeIsFinal, bridgeNeedsVerification } from "../src/domain/bridge";
import type { BridgePlan } from "../src/domain/bridge";
const from = "0x1111111111111111111111111111111111111111",
  to = "0x2222222222222222222222222222222222222222";
function transfer(
  token: Address,
  source: Address = from,
  destination: Address = to,
  amount = 50000000n,
) {
  return {
    address: token,
    topics: encodeEventTopics({
      abi: erc20Abi,
      eventName: "Transfer",
      args: { from: source, to: destination },
    }).filter((topic): topic is Hex => typeof topic === "string"),
    data: encodeAbiParameters([{ type: "uint256" }], [amount]),
  };
}
const plan = {
  chain_id: 1,
  token_address: from,
  amount_base_units: "50000000",
  transaction_hash: `0x${"a".repeat(64)}`,
  created_at: new Date().toISOString(),
  destination_chain_id: 137,
  destination_token_address: POLYMARKET_COLLATERAL,
} as BridgePlan;
const report = {
  fromChainId: "1",
  fromTokenAddress: from,
  fromAmountBaseUnit: "50000000",
  toChainId: "137",
  toTokenAddress: POLYMARKET_COLLATERAL,
  status: "COMPLETED",
  txHash: plan.transaction_hash!,
};
describe("Independent bridge settlement proof", () => {
  it("counts only Transfer logs of the exact token, sender and recipient", () => {
    const valid = transfer(POLYMARKET_COLLATERAL);
    expect(transferredAmount([valid], POLYMARKET_COLLATERAL, to, from)).toBe(
      50000000n,
    );
    expect(transferredAmount([valid], from, to, from)).toBe(0n);
    expect(
      transferredAmount(
        [transfer(POLYMARKET_COLLATERAL, to, from)],
        POLYMARKET_COLLATERAL,
        to,
        from,
      ),
    ).toBe(0n);
    expect(transferredAmount([valid], POLYMARKET_COLLATERAL, from, from)).toBe(
      0n,
    );
    expect(
      transferredAmount(
        [{ ...valid, data: "0x" }],
        POLYMARKET_COLLATERAL,
        to,
        from,
      ),
    ).toBe(0n);
  });
  it("recognizes a completed bridge's source hash without pretending it is a destination receipt", () => {
    expect(settlementReport(plan, report)).toBe("source-reported");
    for (const change of [
      { fromChainId: "137" },
      { fromTokenAddress: to },
      { fromAmountBaseUnit: "1" },
      { toChainId: "1" },
      { toTokenAddress: to },
      { status: "PROCESSING" },
      { txHash: undefined },
    ])
      expect(settlementReport(plan, { ...report, ...change })).toBeNull();
  });
  it("requires a fresh matching destination candidate before reading its chain receipt", () => {
    const destination = {
      ...report,
      txHash: `0x${"b".repeat(64)}`,
      createdTimeMs: Date.now(),
    };
    expect(settlementReport(plan, destination)).toBe("destination-candidate");
    expect(
      settlementReport(plan, {
        ...destination,
        createdTimeMs: Date.now() - 600000,
      }),
    ).toBeNull();
    expect(
      settlementReport(plan, { ...destination, txHash: "solana-hash" }),
    ).toBeNull();
  });
  it("accepts a Polygon USDC.e onramp hop only as a fresh destination candidate, never as pUSD receipt proof", () => {
    const token = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174";
    const deposit = { ...plan, chain_id: 137, token_address: token };
    const hop = {
      ...report,
      fromChainId: "137",
      fromTokenAddress: token,
      toTokenAddress: token,
      txHash: `0x${"b".repeat(64)}`,
      createdTimeMs: Date.now(),
    };
    expect(settlementReport(deposit, hop)).toBe("destination-candidate");
    expect(
      settlementReport(deposit, { ...hop, txHash: deposit.transaction_hash! }),
    ).toBeNull();
    expect(
      settlementReport(deposit, { ...hop, createdTimeMs: Date.now() - 600000 }),
    ).toBeNull();
    expect(
      settlementReport(deposit, { ...hop, toTokenAddress: to }),
    ).toBeNull();
    expect(
      settlementReport({ ...deposit, direction: "Withdrawal" }, hop),
    ).toBeNull();
    // The reported hop token alone cannot prove receipt of trading collateral.
    expect(
      transferredAmount([transfer(token)], POLYMARKET_COLLATERAL, to),
    ).toBe(0n);
  });
});

it("accepts Ethereum to Polygon USDC.e bridge reports only as destination candidates", () => {
  const candidate = {
    ...report,
    toTokenAddress: "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174",
    txHash: `0x${"b".repeat(64)}`,
    createdTimeMs: Date.now(),
  };
  expect(settlementReport(plan, candidate)).toBe("destination-candidate");
  for (const change of [
    { fromChainId: "137" },
    { fromAmountBaseUnit: "1" },
    { toChainId: "1" },
    { toTokenAddress: to },
    { createdTimeMs: Date.now() - 600000 },
    { txHash: plan.transaction_hash! },
  ])
    expect(settlementReport(plan, { ...candidate, ...change })).toBeNull();
  expect(
    settlementReport({ ...plan, direction: "Withdrawal" }, candidate),
  ).toBeNull();
});
it("keeps checking bridge-confirmed transfers until independently verified destination settlement", () => {
  for (const status of [
    "Submitted",
    "SourceConfirmed",
    "BridgeCompleted",
  ] as const) {
    expect(bridgeIsFinal(status)).toBe(false);
    expect(bridgeNeedsVerification({ ...plan, status })).toBe(true);
  }
  for (const status of ["Completed", "Failed"] as const) {
    expect(bridgeIsFinal(status)).toBe(true);
    expect(bridgeNeedsVerification({ ...plan, status })).toBe(false);
  }
  expect(bridgeNeedsVerification({ ...plan, status: "Prepared" })).toBe(false);
  expect(
    bridgeNeedsVerification({
      ...plan,
      status: "Authorizing",
      transaction_hash: null,
    }),
  ).toBe(false);
  expect(bridgeNeedsVerification({ ...plan, status: "Authorizing" })).toBe(
    true,
  );
});
