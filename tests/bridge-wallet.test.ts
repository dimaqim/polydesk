import { ru } from "../src/lib/locale";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  bridgeQuoteSchema,
  fundingNetwork,
  type BridgePlan,
  splitFundingAmount,
} from "../src/domain/bridge";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  write: vi.fn(),
  balance: vi.fn(),
  gas: vi.fn(),
  native: vi.fn(),
  price: vi.fn(),
  owner: vi.fn(),
  transfer: vi.fn(),
}));
vi.mock("../src/domain/injected-wallet", () => ({
  metamaskProvider: async () => ({ request: mocks.request }),
  walletError: (e: unknown) => (e as Error).message,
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
vi.mock("../src/domain/live-wallet", () => ({
  withdrawalOwner: mocks.owner,
  syncWallet: vi.fn().mockResolvedValue(undefined),
}));
import {
  sendBridgeDeposit,
  sendBridgeWithdrawal,
  sendDepositBatch,
  sendWithdrawalBatch,
} from "../src/domain/bridge-wallet";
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
    method === "eth_accounts"
      ? [sender]
      : method === "eth_chainId"
        ? "0x1"
        : null,
  );
  mocks.balance.mockResolvedValue(200000000n);
  mocks.native.mockResolvedValue(1000000000000000000n);
  mocks.gas.mockResolvedValue(70000n);
  mocks.price.mockResolvedValue(1000000000n);
  mocks.write.mockResolvedValue(hash);
  mocks.owner.mockResolvedValue({ transferErc20: mocks.transfer });
  mocks.transfer.mockResolvedValue({
    transactionId: "operation-" + planId,
    transactionHash: null,
  });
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
  it("keeps Polygon native USDC and USDC.e separate and rejects arbitrary token contracts", () => {
    const bridged = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174";
    expect(fundingNetwork(137).symbol).toBe("USDC");
    expect(fundingNetwork(137, bridged).symbol).toBe("USDC.e");
    expect(() => fundingNetwork(1, bridged)).toThrow();
    expect(() => fundingNetwork(137, sender)).toThrow();
  });
  it("sends the reviewed USDC.e contract instead of native USDC", async () => {
    mocks.request.mockImplementation(async ({ method }) =>
      method === "eth_accounts"
        ? [sender]
        : method === "eth_chainId"
          ? "0x89"
          : null,
    );
    const p = {
      ...plan(),
      chain_id: 137,
      token_address: "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174",
    };
    await sendBridgeDeposit(p);
    expect(mocks.write).toHaveBeenCalledWith(
      expect.objectContaining({
        address: p.token_address,
        args: [p.bridge_address, 50000000n],
      }),
    );
  });
  it("rejects a mixed-token batch before reading balances or sending any transfer", async () => {
    const first = {
      ...plan(),
      chain_id: 137,
      token_address: fundingNetwork(137).token,
    };
    const second = {
      ...first,
      id: crypto.randomUUID(),
      token_address: "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174",
    };
    await expect(sendDepositBatch([first, second], vi.fn())).rejects.toThrow(
      "одну сеть",
    );
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.balance).not.toHaveBeenCalled();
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
    expect(mocks.request).toHaveBeenCalledTimes(4);
  });
  it("refuses an expired quote after waiting for the phone or a changed wallet network", async () => {
    const p = plan();
    mocks.request.mockImplementation(async ({ method }) =>
      method === "eth_accounts"
        ? [sender]
        : method === "eth_chainId"
          ? "0x89"
          : null,
    );
    await expect(sendBridgeDeposit(p)).rejects.toThrow(
      "Сеть MetaMask изменилась",
    );
    expect(mocks.write).not.toHaveBeenCalled();
    mocks.gas.mockImplementationOnce(async () => {
      p.created_at = new Date(Date.now() - 121000).toISOString();
      return 70000n;
    });
    await expect(sendBridgeDeposit(p)).rejects.toThrow("во время подключения");
    expect(mocks.write).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps the sent hash when journal submission fails; retry never sends funds again", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        Response.json({ plan: { ...plan(), status: "Authorizing" } }),
      )
      .mockRejectedValueOnce(Error("offline"));
    await expect(sendBridgeDeposit(plan())).rejects.toThrow(
      "Не отправляйте повторно",
    );
    await sendBridgeDeposit(plan());
    expect(mocks.write).toHaveBeenCalledTimes(1);
  });
});

describe("Distribution and owner withdrawals", () => {
  it("stops a withdrawal batch at the first missing owner without sending later accounts", async () => {
    const p: BridgePlan = {
      ...plan(),
      direction: "Withdrawal",
      recipient_address: sender,
      destination_chain_id: 137,
    };
    const later = { ...p, id: crypto.randomUUID(), wallet_id: "later" };
    mocks.owner.mockRejectedValueOnce(Error("Relayer API Key required"));
    const wallet = {
      id: p.wallet_id,
      tradingWalletAddress: p.trading_address,
    } as import("../src/domain/types").Wallet;
    await expect(
      sendWithdrawalBatch([p, later], [wallet], () => {}),
    ).rejects.toThrow("0 из 2");
    expect(mocks.transfer).not.toHaveBeenCalled();
    expect(mocks.owner).toHaveBeenCalledTimes(1);
  });
  it("rejects mixed withdrawal recipients before asking any owner to sign", async () => {
    const p: BridgePlan = {
      ...plan(),
      direction: "Withdrawal",
      recipient_address: sender,
      destination_chain_id: 137,
    };
    await expect(
      sendWithdrawalBatch(
        [
          p,
          {
            ...p,
            id: crypto.randomUUID(),
            recipient_address: p.trading_address,
          },
        ],
        [],
        () => {},
      ),
    ).rejects.toThrow("один Main");
    expect(mocks.owner).not.toHaveBeenCalled();
    expect(mocks.transfer).not.toHaveBeenCalled();
  });
  it("distributes exactly without creating or losing decimal base units", () => {
    expect(splitFundingAmount("150", 3)).toEqual(["50", "50", "50"]);
    expect(splitFundingAmount("0.01", 3)).toEqual([
      "0.003334",
      "0.003333",
      "0.003333",
    ]);
    expect(() => splitFundingAmount("1e3", 3)).toThrow();
    expect(() => splitFundingAmount("0.000001", 3)).toThrow();
  });
  it("checks aggregate USDC and native gas before sending any batch", async () => {
    const p = plan(),
      other = { ...p, id: crypto.randomUUID(), amount_base_units: "190000000" };
    await expect(sendDepositBatch([p, other], () => {})).rejects.toThrow(
      "Ничего не отправлено",
    );
    expect(mocks.write).not.toHaveBeenCalled();
    mocks.balance.mockResolvedValue(500000000n);
    mocks.native.mockResolvedValue(0n);
    await expect(sendDepositBatch([p, other], () => {})).rejects.toThrow(
      "комиссии всех",
    );
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("fails before transfer if the server does not acquire the sending lock", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(Error("lock unavailable"));
    await expect(sendBridgeDeposit(plan())).rejects.toThrow("lock unavailable");
    expect(mocks.write).not.toHaveBeenCalled();
  });
  it("sends withdrawal only through the owner and recovers its Relayer ID without another transfer", async () => {
    const p: BridgePlan = {
      ...plan(),
      direction: "Withdrawal",
      chain_id: 137,
      source_address: plan().trading_address,
      recipient_address: sender,
      destination_chain_id: 1,
      token_address: "0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB",
    };
    const wallet = {
      id: p.wallet_id,
      tradingWalletAddress: p.trading_address,
    } as import("../src/domain/types").Wallet;
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      const b = JSON.parse(String(init?.body));
      return Response.json({
        plan: {
          ...p,
          status: b.action === "authorize" ? "Authorizing" : "Submitted",
          relayer_id: b.relayerId ?? null,
        },
      });
    });
    await sendBridgeWithdrawal(p, wallet);
    await sendBridgeWithdrawal(p, wallet);
    expect(mocks.owner).toHaveBeenCalledTimes(1);
    expect(mocks.transfer).toHaveBeenCalledTimes(1);
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.transfer).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenAddress: p.token_address,
        recipientAddress: p.bridge_address,
        amount: 50000000n,
      }),
    );
  });
  it("does not submit withdrawal using a trading-only session or unknown owner", async () => {
    mocks.owner.mockRejectedValueOnce(Error("Relayer API Key required"));
    const p: BridgePlan = {
      ...plan(),
      direction: "Withdrawal",
      recipient_address: sender,
    };
    await expect(
      sendBridgeWithdrawal(p, {
        id: p.wallet_id,
        tradingWalletAddress: p.trading_address,
      } as import("../src/domain/types").Wallet),
    ).rejects.toThrow("Relayer API");
    expect(mocks.transfer).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
