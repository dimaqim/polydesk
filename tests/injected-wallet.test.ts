import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const signer = "0x1111111111111111111111111111111111111111";
beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("MetaMask connection boundary", () => {
  it("selects the EIP-6963 MetaMask provider, not a competing extension, without trading auth or signatures", async () => {
    const request = vi.fn().mockResolvedValue([signer]);
    const other = vi.fn();
    const surface = Object.assign(new EventTarget(), {
      ethereum: { request: other, isMetaMask: true },
    });
    surface.addEventListener("eip6963:requestProvider", () =>
      surface.dispatchEvent(
        new CustomEvent("eip6963:announceProvider", {
          detail: { info: { rdns: "io.metamask" }, provider: { request } },
        }),
      ),
    );
    vi.stubGlobal("window", surface);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { connectInjectedWallet } =
      await import("../src/domain/injected-wallet");
    await expect(connectInjectedWallet()).resolves.toEqual({
      wallet: signer,
      signer,
    });
    expect(request.mock.calls).toEqual([[{ method: "eth_requestAccounts" }]]);
    expect(other).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("supports a legacy MetaMask and an explicitly supplied Polymarket wallet", async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockResolvedValue([signer]);
    vi.stubGlobal(
      "window",
      Object.assign(new EventTarget(), {
        ethereum: {
          providers: [
            { isPhantom: true, isMetaMask: true, request: vi.fn() },
            { isMetaMask: true, request },
          ],
        },
      }),
    );
    const { connectInjectedWallet } =
      await import("../src/domain/injected-wallet");
    const wallet = "0x2222222222222222222222222222222222222222";
    const connection = connectInjectedWallet(wallet);
    await vi.advanceTimersByTimeAsync(200);
    await expect(connection).resolves.toEqual({ wallet, signer });
    expect(request).toHaveBeenCalledTimes(1);
    await expect(connectInjectedWallet("invalid")).rejects.toThrow(
      "корректный адрес",
    );
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("explains permission rejection and already-pending requests in Russian", async () => {
    const { walletError } = await import("../src/domain/injected-wallet");
    expect(walletError({ code: 4001 })).toContain("отменено");
    expect(walletError({ cause: { code: -32002 } })).toContain(
      "уже открыт запрос",
    );
    expect(walletError({ code: 4100 })).toContain("Разрешите");
  });
  it("distinguishes SDK access and transport failures without exposing response secrets", async () => {
    const { walletError } = await import("../src/domain/injected-wallet");
    const access = Object.assign(
      Error("private key-like response content must not be shown"),
      { name: "RequestRejectedError", status: 403 },
    );
    expect(walletError(access, "Polymarket")).toContain("PM-ACCESS-403");
    expect(walletError(access, "Polymarket")).not.toContain("private key-like");
    expect(
      walletError({ name: "TransportError", cause: access }, "Polymarket"),
    ).toContain("PM-ACCESS-403");
    expect(walletError({ name: "TransportError" }, "Polymarket")).toContain(
      "PM-NETWORK",
    );
    expect(
      walletError(
        { name: "SigningError", cause: { code: 4001 } },
        "Polymarket",
      ),
    ).toContain("отменено");
    expect(walletError({ name: "TimeoutError" }, "Polymarket")).toContain(
      "могла отправиться",
    );
    expect(
      walletError({ name: "RequestRejectedError", status: 429 }, "Polymarket"),
    ).toContain("PM-RATE-LIMIT");
    expect(walletError(Error("unclassified"), "Polymarket")).toContain(
      "PM-UNKNOWN",
    );
  });
  it("switches to Polygon only for signing, and adds the chain if missing", async () => {
    const { ensurePolygon } = await import("../src/domain/injected-wallet");
    const request = vi
      .fn()
      .mockResolvedValueOnce("0x1")
      .mockRejectedValueOnce({ code: 4902 })
      .mockResolvedValue(null);
    await ensurePolygon({ request } as never);
    expect(request.mock.calls.map(([input]) => input.method)).toEqual([
      "eth_chainId",
      "wallet_switchEthereumChain",
      "wallet_addEthereumChain",
      "wallet_switchEthereumChain",
    ]);
    expect(request.mock.calls[2][0].params[0].chainId).toBe("0x89");
  });
});

describe("Explicit owner account choice", () => {
  it("opens the MetaMask account picker, then verifies the actual selected address without signing", async () => {
    const request = vi.fn(async ({ method }) =>
      method === "eth_requestAccounts" || method === "eth_accounts"
        ? [signer]
        : [],
    );
    const surface = Object.assign(new EventTarget(), {
      ethereum: { isMetaMask: true, request },
    });
    surface.addEventListener("eip6963:requestProvider", () =>
      surface.dispatchEvent(
        new CustomEvent("eip6963:announceProvider", {
          detail: { info: { rdns: "io.metamask" }, provider: { request } },
        }),
      ),
    );
    vi.stubGlobal("window", surface);
    const { chooseWalletAccount, requireWalletAccount } =
      await import("../src/domain/injected-wallet");
    expect((await chooseWalletAccount()).account).toBe(signer);
    await expect(
      requireWalletAccount("0x2222222222222222222222222222222222222222"),
    ).rejects.toThrow("Сейчас выбран");
    expect(request.mock.calls.map(([r]) => r.method)).toEqual([
      "wallet_requestPermissions",
      "eth_accounts",
      "eth_accounts",
    ]);
  });
});

it("uses the explicitly authorized owner even when it is not the first MetaMask account", async () => {
  const second = "0x2222222222222222222222222222222222222222";
  const request = vi.fn().mockResolvedValue([signer, second]);
  const surface = Object.assign(new EventTarget(), {
    ethereum: { isMetaMask: true, request },
  });
  surface.addEventListener("eip6963:requestProvider", () =>
    surface.dispatchEvent(
      new CustomEvent("eip6963:announceProvider", {
        detail: { info: { rdns: "io.metamask" }, provider: { request } },
      }),
    ),
  );
  vi.stubGlobal("window", surface);
  const { requireWalletAccount } =
    await import("../src/domain/injected-wallet");
  expect((await requireWalletAccount(second)).account).toBe(second);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][0].method).toBe("eth_accounts");
});
it("requests account access only when MetaMask has not granted any accounts", async () => {
  const request = vi.fn(async ({ method }) =>
    method === "eth_accounts" ? [] : [signer],
  );
  const surface = Object.assign(new EventTarget(), {
    ethereum: { isMetaMask: true, request },
  });
  surface.addEventListener("eip6963:requestProvider", () =>
    surface.dispatchEvent(
      new CustomEvent("eip6963:announceProvider", {
        detail: { info: { rdns: "io.metamask" }, provider: { request } },
      }),
    ),
  );
  vi.stubGlobal("window", surface);
  const { requireWalletAccount } =
    await import("../src/domain/injected-wallet");
  expect((await requireWalletAccount(signer)).account).toBe(signer);
  expect(request.mock.calls.map(([r]) => r.method)).toEqual([
    "eth_accounts",
    "eth_requestAccounts",
  ]);
});
