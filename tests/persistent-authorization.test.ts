import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { SecureClient } from "@polymarket/client";
import type { Wallet } from "../src/domain/types";
import { authorizeTradingSession } from "../src/domain/live-wallet";
import {
  clearWalletSessions,
  ownerClients,
  relayerOwners,
  pendingTradingKeys,
  activeTradingSession,
} from "../src/domain/wallet-sessions";
const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  grant: vi.fn(),
  require: vi.fn(),
}));
vi.mock("../src/domain/injected-wallet", () => ({
  requireWalletAccount: mocks.require,
  ensurePolygon: vi.fn(),
  connectInjectedWallet: vi.fn(),
}));
vi.mock("@polymarket/client", async (original) => ({
  ...(await original<typeof import("@polymarket/client")>()),
  createSecureClient: mocks.create,
}));
const wallet = {
  id: "one",
  walletType: "injected",
  signerAddress: "0x2222222222222222222222222222222222222222",
  tradingWalletAddress: "0x1111111111111111111111111111111111111111",
} as Wallet;
beforeEach(() => {
  clearWalletSessions();
  vi.clearAllMocks();
  ownerClients.set(wallet.tradingWalletAddress, {
    account: { walletType: 3 },
    credentials: {
      key: "owner-credential",
      secret: "owner-secret",
      passphrase: "owner-passphrase",
    },
    authorizeSessionKey: mocks.grant,
  } as unknown as SecureClient);
  relayerOwners.add(wallet.tradingWalletAddress);
  mocks.require.mockResolvedValue({ provider: {} });
  mocks.grant.mockImplementation(async ({ address }) => ({
    sessionKey: {
      address,
      scopes: ["CLOB"],
      validUntil: Math.floor(Date.now() / 1000) + 3600,
    },
  }));
  mocks.create.mockResolvedValue({
    credentials: { key: "test", secret: "test", passphrase: "test" },
  });
});
afterEach(() => {
  clearWalletSessions();
  vi.unstubAllGlobals();
});
it("retries a failed encrypted save using the same key instead of requesting another owner grant", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: "unavailable" }, { status: 502 }),
    )
    .mockImplementation(async (_url, init) => {
      const body = JSON.parse(init.body);
      return Response.json({
        session: {
          address: (await import("viem/accounts")).privateKeyToAddress(
            body.secret.key,
          ),
          scopes: ["CLOB"],
          validUntil: Math.floor(Date.now() / 1000) + 3600,
        },
      });
    });
  vi.stubGlobal("fetch", fetcher);
  await expect(authorizeTradingSession(wallet)).rejects.toThrow(
    "Сохранить доступ повторно",
  );
  expect(pendingTradingKeys.has(wallet.tradingWalletAddress)).toBe(true);
  await authorizeTradingSession(wallet);
  expect(mocks.grant).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(activeTradingSession(wallet.tradingWalletAddress)?.persistent).toBe(
    true,
  );
  expect(pendingTradingKeys.size).toBe(0);
  ownerClients.clear();
  relayerOwners.clear();
  await authorizeTradingSession(wallet);
  expect(mocks.require).toHaveBeenCalledTimes(1);
});
