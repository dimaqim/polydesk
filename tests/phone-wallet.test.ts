import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const owner = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";
const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
  request: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
  cash: vi.fn(),
  native: vi.fn(),
  gas: vi.fn(),
  price: vi.fn(),
}));
vi.mock("@metamask/connect-evm", () => ({ createEVMClient: mocks.create }));
vi.mock("viem", async (original) => ({
  ...(await original<typeof import("viem")>()),
  createPublicClient: () => ({
    readContract: mocks.cash,
    getBalance: mocks.native,
    estimateContractGas: mocks.gas,
    getGasPrice: mocks.price,
  }),
}));
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), {
      location: { origin: "https://polydesk.example" },
    }),
  );
  mocks.connect.mockResolvedValue({ accounts: [owner], chainId: "0x1" });
  mocks.disconnect.mockResolvedValue(undefined);
  mocks.request.mockResolvedValue([owner]);
  mocks.create.mockResolvedValue({
    connect: mocks.connect,
    disconnect: mocks.disconnect,
    getProvider: () => ({
      request: mocks.request,
      on: mocks.on,
      removeListener: mocks.removeListener,
    }),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("Phone owner wallet", () => {
  it("loads the official SDK only on demand, forces phone QR, disables analytics and requests accounts without signatures", async () => {
    const phone = await import("../src/domain/phone-wallet");
    expect(mocks.create).not.toHaveBeenCalled();
    expect(phone.phoneWalletState()).toBe("disconnected");
    await expect(phone.connectPhoneWallet(137, owner)).resolves.toEqual([
      owner,
    ]);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        dapp: { name: "PolyDesk", url: "https://polydesk.example" },
        ui: { headless: true, preferExtension: false, showInstallModal: false },
        analytics: { enabled: false },
        skipAutoAnnounce: true,
        api: {
          supportedNetworks: expect.objectContaining({
            "0x1": expect.any(String),
            "0x89": expect.any(String),
            "0xa4b1": expect.any(String),
            "0x2105": expect.any(String),
          }),
        },
      }),
    );
    expect(mocks.connect).toHaveBeenCalledWith({
      chainIds: ["0x89"],
      account: owner,
    });
    expect(mocks.request).not.toHaveBeenCalled();
    expect(phone.phoneWalletState()).toBe("connected");
    const { metamaskProvider } = await import("../src/domain/injected-wallet");
    expect(await metamaskProvider()).toBe(phone.activePhoneProvider());
  });
  it("opens phone QR automatically when no extension exists", async () => {
    vi.useFakeTimers();
    const { metamaskProvider } = await import("../src/domain/injected-wallet");
    const result = metamaskProvider();
    await vi.advanceTimersByTimeAsync(201);
    expect(await result).toBeDefined();
    expect(mocks.connect).toHaveBeenCalledTimes(1);
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("does not start a phone session if logout occurs during extension discovery", async () => {
    vi.useFakeTimers();
    const { metamaskProvider } = await import("../src/domain/injected-wallet");
    const { disconnectPhoneWallet } =
      await import("../src/domain/phone-wallet");
    const result = metamaskProvider();
    const rejected = expect(result).rejects.toThrow("Подключение прервано");
    await disconnectPhoneWallet();
    await vi.advanceTimersByTimeAsync(201);
    await rejected;
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("coalesces repeated clicks into one connection", async () => {
    const { connectPhoneWallet } = await import("../src/domain/phone-wallet");
    const first = connectPhoneWallet(1, owner),
      second = connectPhoneWallet(1, owner);
    expect(first).toBe(second);
    await first;
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.connect).toHaveBeenCalledTimes(1);
  });
  it("rejects a different Main and disconnects the unaccepted session", async () => {
    mocks.connect.mockResolvedValueOnce({ accounts: [other], chainId: "0x1" });
    const phone = await import("../src/domain/phone-wallet");
    await expect(phone.connectPhoneWallet(1, owner)).rejects.toThrow(
      "другой кошелёк",
    );
    await vi.waitFor(() => expect(mocks.disconnect).toHaveBeenCalled());
    expect(phone.activePhoneProvider()).toBeUndefined();
    expect(mocks.request).not.toHaveBeenCalled();
    await expect(phone.connectPhoneWallet(1, owner)).resolves.toEqual([owner]);
  });
  it("handles a cancelled QR flow and allows a fresh retry", async () => {
    mocks.connect.mockRejectedValueOnce({ code: 4001 });
    const phone = await import("../src/domain/phone-wallet");
    await expect(phone.connectPhoneWallet()).rejects.toEqual({ code: 4001 });
    await vi.waitFor(() =>
      expect(phone.phoneWalletState()).toBe("disconnected"),
    );
    await phone.connectPhoneWallet();
    expect(phone.phoneWalletState()).toBe("connected");
  });
  it("invalidates an in-flight connection on logout; a late QR approval cannot reattach", async () => {
    let approve!: (value: unknown) => void;
    mocks.connect.mockReturnValueOnce(
      new Promise((resolve) => {
        approve = resolve;
      }),
    );
    const phone = await import("../src/domain/phone-wallet");
    const connecting = phone.connectPhoneWallet();
    const assertion = expect(connecting).rejects.toThrow("отключён");
    await vi.waitFor(() => expect(mocks.connect).toHaveBeenCalled());
    await phone.disconnectPhoneWallet();
    approve({ accounts: [owner], chainId: "0x1" });
    await assertion;
    expect(phone.activePhoneProvider()).toBeUndefined();
    expect(phone.phoneWalletState()).toBe("disconnected");
  });
  it("prevents a retained signing client from requesting signatures after disconnect", async () => {
    const phone = await import("../src/domain/phone-wallet");
    await phone.connectPhoneWallet();
    const stale = phone.activePhoneProvider()!;
    await phone.disconnectPhoneWallet();
    await expect(
      stale.request({ method: "eth_requestAccounts" }),
    ).rejects.toThrow("отключён");
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("marks a phone disconnect immediately and refuses stale requests", async () => {
    const phone = await import("../src/domain/phone-wallet");
    await phone.connectPhoneWallet();
    const stale = phone.activePhoneProvider()!;
    const callback = mocks.on.mock.calls.find(
      ([name]) => name === "disconnect",
    )![1];
    callback();
    expect(phone.phoneWalletState()).toBe("disconnected");
    await expect(
      stale.request({ method: "eth_requestAccounts" }),
    ).rejects.toThrow("отключён");
  });
  it("publishes the SDK QR URI only in RAM, clears it on cancellation and detaches the listener", async () => {
    let approve!: (value: unknown) => void;
    mocks.connect.mockReturnValueOnce(
      new Promise((resolve) => {
        approve = resolve;
      }),
    );
    const phone = await import("../src/domain/phone-wallet");
    const connecting = phone.connectPhoneWallet();
    const rejected = expect(connecting).rejects.toThrow("отключён");
    await vi.waitFor(() => expect(mocks.connect).toHaveBeenCalled());
    const show = mocks.on.mock.calls.find(
      ([name]) => name === "display_uri",
    )![1];
    show("metamask://mwp?p=only-a-test-session");
    expect(phone.phoneWalletURI()).toContain("only-a-test-session");
    await phone.disconnectPhoneWallet();
    expect(phone.phoneWalletURI()).toBe("");
    await rejected;
    approve({ accounts: [owner], chainId: "0x1" });
    await vi.waitFor(() =>
      expect(mocks.removeListener).toHaveBeenCalledWith("display_uri", show),
    );
    show("metamask://mwp?p=stale");
    expect(phone.phoneWalletURI()).toBe("");
  });
  it("a missing phone approval times out instead of leaving the form stuck", async () => {
    vi.useFakeTimers();
    mocks.connect.mockReturnValueOnce(new Promise(() => {}));
    const phone = await import("../src/domain/phone-wallet");
    const result = phone.connectPhoneWallet();
    const rejected = expect(result).rejects.toThrow(
      "Время подключения истекло",
    );
    await vi.advanceTimersByTimeAsync(120001);
    await rejected;
    expect(phone.phoneWalletState()).toBe("disconnected");
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("routes an explicitly confirmed deposit through the phone provider using the actual viem signer, then retains its receipt", async () => {
    const hash = `0x${"a".repeat(64)}`;
    mocks.request.mockImplementation(async ({ method }) => {
      if (method === "eth_accounts") return [owner];
      if (method === "eth_chainId") return "0x1";
      if (method === "wallet_switchEthereumChain") return null;
      if (method === "eth_sendTransaction") return hash;
      throw Error(`Unexpected wallet method: ${method}`);
    });
    mocks.cash.mockResolvedValue(100000000n);
    mocks.native.mockResolvedValue(1000000000000000000n);
    mocks.gas.mockResolvedValue(70000n);
    mocks.price.mockResolvedValue(1000000000n);
    const { connectPhoneWallet, disconnectPhoneWallet } =
      await import("../src/domain/phone-wallet");
    const { fundingNetwork } = await import("../src/domain/bridge");
    const { sendBridgeDeposit } = await import("../src/domain/bridge-wallet");
    const plan = {
      id: crypto.randomUUID(),
      wallet_id: "phone-test-wallet",
      source_address: owner,
      trading_address: other,
      bridge_address: "0x3333333333333333333333333333333333333333",
      chain_id: 1,
      token_address: fundingNetwork(1).token,
      amount_base_units: "5000000",
      quote: {
        estInputUsd: 5,
        estOutputUsd: 4.9,
        estToTokenBaseUnit: "4900000",
        quoteId: "test-only",
        estCheckoutTimeMs: 30000,
        estFeeBreakdown: { minReceived: 4.8, totalImpactUsd: 0.1 },
      },
      status: "Prepared" as const,
      transaction_hash: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          plan: { ...plan, transaction_hash: hash, status: "Submitted" },
        }),
      ),
    );
    await connectPhoneWallet(1, owner);
    expect(mocks.request).not.toHaveBeenCalled();
    await sendBridgeDeposit(plan);
    const transaction = mocks.request.mock.calls.find(
      ([r]) => r.method === "eth_sendTransaction",
    )![0].params[0];
    expect(transaction.from.toLowerCase()).toBe(owner);
    expect(transaction.to.toLowerCase()).toBe(plan.token_address.toLowerCase());
    // ERC-20 transfer(recipient, 5 USDC); not an allowance or unrestricted call.
    expect(transaction.data.toLowerCase()).toBe(
      `0xa9059cbb${plan.bridge_address.slice(2).padStart(64, "0")}${5000000n.toString(16).padStart(64, "0")}`,
    );
    expect(
      vi
        .mocked(fetch)
        .mock.calls.map(
          ([, options]) => JSON.parse(options!.body as string).action,
        ),
    ).toEqual(["authorize", "submitted"]);
    await sendBridgeDeposit(plan);
    expect(
      mocks.request.mock.calls.filter(
        ([r]) => r.method === "eth_sendTransaction",
      ),
    ).toHaveLength(1);
    await disconnectPhoneWallet();
  });
});
