import { ru } from "../src/lib/locale";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  bridgeQuoteSchema,
  fundingNetwork,
  type BridgePlan,
} from "../src/domain/bridge";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  write: vi.fn(),
  balance: vi.fn(),
  gas: vi.fn(),
  native: vi.fn(),
  price: vi.fn(),
}));
vi.mock("../src/domain/injected-wallet", () => ({
  metamaskProvider: async () => ({ request: mocks.request }),
}));
vi.mock("viem", async (importOriginal) => ({
  ...(await importOriginal<typeof import("viem")>()),
  createWalletClient: () => ({ writeContract: mocks.write }),
  createPublicClient: () => ({
    readContract: mocks.balance,
    estimateContractGas: mocks.gas,
    getBalance: mocks.native,
    getGasPrice: mocks.price,
  }),
}));
import { sendBridgeDeposit } from "../src/domain/bridge-wallet";
const sender = "0x1111111111111111111111111111111111111111";
const hash = `0x${"a".repeat(64)}`;
let planId = "";
const plan = (): BridgePlan => ({
  id: planId,
  wallet_id: "wallet-one",
  source_address: sender,
  trading_address: "0x2222222222222222222222222222222222222222",
  bridge_address: "0x3333333333333333333333333333333333333333",
  chain_id: 1,
  token_address: fundingNetwork(1).token,
  amount_base_units: "50000000",
  quote: {
    estInputUsd: 50,
    estOutputUsd: 49,
    estToTokenBaseUnit: "49000000",
    quoteId: "quote",
    estCheckoutTimeMs: 45000,
    estFeeBreakdown: { minReceived: 48, totalImpactUsd: 1 },
  },
  transaction_hash: null,
  status: "Prepared",
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});
beforeEach(() => {
  planId = crypto.randomUUID();
  vi.clearAllMocks();
  const memory = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  });
  mocks.request.mockImplementation(async ({ method }) =>
    method === "eth_accounts" ? [sender] : null,
  );
  mocks.balance.mockResolvedValue(200000000n);
  mocks.native.mockResolvedValue(1000000000000000000n);
  mocks.gas.mockResolvedValue(70000n);
  mocks.price.mockResolvedValue(1000000000n);
  mocks.write.mockResolvedValue(hash);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        plan: { ...plan(), transaction_hash: hash, status: "Submitted" },
      }),
    ),
  );
});
afterEach(() => vi.unstubAllGlobals());
describe("Real deposit safety", () => {
  it("keeps the deposit USDC asset distinct from trading pUSD in presentation", () => {
    expect(ru("USDC · Polygon")).toBe("USDC · Polygon");
    expect(ru("pUSD")).toBe("pUSD");
  });
  it("rejects unsupported source chains and incomplete quote responses", () => {
    expect(() => fundingNetwork(56)).toThrow();
    expect(bridgeQuoteSchema.safeParse({ estOutputUsd: 50 }).success).toBe(
      false,
    );
  });
  it("checks Main, source balance, gas and quote age before any transfer", async () => {
    mocks.request.mockResolvedValueOnce([plan().trading_address]);
    await expect(sendBridgeDeposit(plan())).rejects.toThrow("тот же Main");
    expect(mocks.write).not.toHaveBeenCalled();
    mocks.balance.mockResolvedValueOnce(1n);
    await expect(sendBridgeDeposit(plan())).rejects.toThrow(
      "недостаточно USDC",
    );
    expect(mocks.write).not.toHaveBeenCalled();
    mocks.native.mockResolvedValueOnce(0n);
    await expect(sendBridgeDeposit(plan())).rejects.toThrow("комиссии");
    expect(mocks.write).not.toHaveBeenCalled();
    await expect(
      sendBridgeDeposit({
        ...plan(),
        created_at: new Date(Date.now() - 121000).toISOString(),
      }),
    ).rejects.toThrow("устарел");
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("transfers only the reviewed USDC amount to the account-specific bridge and persists a retry receipt", async () => {
    const p = plan();
    await sendBridgeDeposit(p);
    expect(mocks.request).toHaveBeenCalledWith({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0x1" }],
    });
    expect(mocks.write).toHaveBeenCalledWith(
      expect.objectContaining({
        account: sender,
        address: fundingNetwork(1).token,
        functionName: "transfer",
        args: [p.bridge_address, 50000000n],
      }),
    );
    await sendBridgeDeposit(p);
    expect(mocks.write).toHaveBeenCalledTimes(1);
    expect(mocks.request).toHaveBeenCalledTimes(2);
  });
  it("keeps the sent hash when journal submission fails; retry never sends funds again", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(Error("offline"));
    await expect(sendBridgeDeposit(plan())).rejects.toThrow(
      "Не отправляйте повторно",
    );
    await sendBridgeDeposit(plan());
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });
});
