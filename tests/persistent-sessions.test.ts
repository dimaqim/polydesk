import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { generatePrivateKey } from "viem/accounts";
import type { Wallet } from "../src/domain/types";
import {
  activeTradingSession,
  clearWalletSessions,
  tradingSessionErrors,
} from "../src/domain/wallet-sessions";
import {
  restoreTradingSession,
  invalidateSessionRestore,
} from "../src/domain/persistent-sessions";
const mocks = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@polymarket/client", () => ({
  createSecureClient: mocks.create,
  forkEnvironmentConfig: vi.fn(),
}));
vi.mock("@polymarket/client/viem", () => ({ privateKey: vi.fn() }));
const wallet = {
  id: "one",
  tradingWalletAddress: "0x1111111111111111111111111111111111111111",
} as Wallet;
function restored() {
  return {
    session: {
      address: "0x2222222222222222222222222222222222222222",
      scopes: ["CLOB"],
      validUntil: Date.now() / 1000 + 3600,
    },
    secret: {
      key: generatePrivateKey(),
      credentials: { key: "test", secret: "test", passphrase: "test" },
    },
  };
}
beforeEach(() => {
  clearWalletSessions();
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({ account: {} });
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearWalletSessions();
});
it("restores an existing scoped client after a reload without any wallet provider and deduplicates concurrent callers", async () => {
  const fetcher = vi.fn(async () => Response.json(restored()));
  vi.stubGlobal("fetch", fetcher);
  await Promise.all([
    restoreTradingSession(wallet),
    restoreTradingSession(wallet),
  ]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(activeTradingSession(wallet.tradingWalletAddress)?.persistent).toBe(
    true,
  );
  clearWalletSessions();
  expect(activeTradingSession(wallet.tradingWalletAddress)).toBeUndefined();
  await restoreTradingSession(wallet);
  expect(activeTradingSession(wallet.tradingWalletAddress)?.persistent).toBe(
    true,
  );
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("does not resurrect authorization when logout or explicit disconnect overtakes an in-flight restoration", async () => {
  for (const invalidate of [
    () => clearWalletSessions(),
    () => invalidateSessionRestore(wallet),
  ]) {
    let resolve!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        }),
    );
    const pending = restoreTradingSession(wallet);
    invalidate();
    resolve(Response.json(restored()));
    await pending;
    expect(activeTradingSession(wallet.tradingWalletAddress)).toBeUndefined();
  }
});
it("does not create or sign a new grant after a network failure and clears a revoked saved client", async () => {
  vi.stubGlobal("fetch", async () => Response.json(restored()));
  await restoreTradingSession(wallet);
  vi.stubGlobal("fetch", async () => {
    throw Error("temporary network error");
  });
  await restoreTradingSession(wallet);
  expect(tradingSessionErrors.get(wallet.tradingWalletAddress)).toContain(
    "network",
  );
  vi.stubGlobal("fetch", async () =>
    Response.json({ error: "revoked" }, { status: 409 }),
  );
  await restoreTradingSession(wallet);
  expect(activeTradingSession(wallet.tradingWalletAddress)).toBeUndefined();
  expect(mocks.create).toHaveBeenCalledTimes(1);
});
