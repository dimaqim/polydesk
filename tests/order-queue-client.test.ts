import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import type { SecureClient } from "@polymarket/client";
import type { OrderQueue } from "../src/domain/order-queue";
const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  epoch: 0,
  workspace: "workspace",
  clients: new Map(),
  prepared: new Map(),
  owners: new Map(),
  connectOwner: vi.fn(),
  restore: vi.fn(),
  errors: new Map(),
  wallets: [] as {
    id: string;
    tradingWalletAddress: string;
    signerAddress: string;
  }[],
}));
vi.mock("../src/domain/store", () => ({
  useWorkspace: {
    getState: () => ({
      workspaceId: mocks.workspace,
      refresh: mocks.refresh,
      data: { wallets: mocks.wallets },
    }),
  },
}));
vi.mock("../src/domain/wallet-sessions", () => ({
  tradingClients: mocks.clients,
  ownerClients: mocks.owners,
  preparedQueueOrders: mocks.prepared,
  walletSessionEpoch: () => mocks.epoch,
  tradingSessionErrors: mocks.errors,
}));
vi.mock("../src/domain/persistent-sessions", () => ({
  restoreTradingSession: mocks.restore,
}));
vi.mock("@polymarket/client", () => ({
  OrderSide: { BUY: "BUY" },
  OrderType: { GTC: "GTC" },
}));
vi.mock("../src/domain/live-wallet", () => ({
  connectQueueOwner: mocks.connectOwner,
}));
import {
  startOrderQueueRunner,
  useOrderQueues,
  prepareQueueOrders,
  requireQueueSessions,
  queueControl,
  queueAuth,
} from "../src/domain/order-queue-client";
let q: OrderQueue,
  filled = false;
let cleanups: (() => void)[] = [];
const place = vi.fn();
const post = vi.fn();
const sign = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.refresh.mockResolvedValue(undefined);
  mocks.restore.mockResolvedValue(undefined);
  mocks.errors.clear();
  mocks.clients.clear();
  mocks.prepared.clear();
  mocks.owners.clear();
  mocks.epoch = 0;
  filled = false;
  vi.stubGlobal("window", new EventTarget());
  const memory = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => memory.set(k, v),
  });
  const steps = ["one", "two"].map((id, i) => ({
    walletId: id,
    name: id,
    address: `0x${String(i + 1).repeat(40)}`,
    owner: `0x${String(i + 1).repeat(40)}`,
    budget: "50",
    size: "90.9",
    spend: "49.995",
    status: "Ready" as const,
  }));
  q = {
    id: crypto.randomUUID(),
    workspace_id: mocks.workspace,
    plan: {
      id: "plan",
      user: "user",
      workspace: mocks.workspace,
      expires: Date.now() + 10000,
      marketId: "m",
      marketName: "Match",
      outcomeId: "outcome",
      outcomeName: "Team",
      assetId: "123",
      price: "0.55",
      requestedPrice: "0.55",
      tick: 0.01,
      steps,
    },
    steps,
    cursor: 0,
    status: "Running",
    revision: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  q.plan.id = q.id;
  q.plan.steps = structuredClone(steps);
  q.plan.issuedAt = new Date().toISOString();
  mocks.wallets = steps.map((s) => ({
    id: s.walletId,
    tradingWalletAddress: s.address,
    signerAddress: s.owner,
  }));
  for (const step of steps)
    mocks.clients.set(step.address.toLowerCase(), {
      session: { validUntil: Date.now() / 1000 + 3600, scopes: ["CLOB"] },
      client: {
        account: { signer: step.owner },
        credentials: { key: "test" },
        placeLimitOrder: place,
        subscribe: vi.fn().mockRejectedValue(Error("stream unavailable")),
      } as unknown as SecureClient,
    });
  place.mockImplementation(async () => ({
    ok: true,
    orderId: `id-${q.cursor}`,
  }));
  post.mockImplementation(async () => ({
    ok: true,
    orderId: `id-${q.cursor}`,
  }));
  sign.mockImplementation(async (wallet) => ({
    maker: wallet.tradingWalletAddress,
    tokenId: "123",
    side: "BUY",
    orderType: "GTC",
    makerAmount: "49995000",
    takerAmount: "90900000",
  }));
  mocks.connectOwner.mockImplementation(async (wallet) => {
    const client = {
      account: { signer: wallet.signerAddress },
      credentials: { key: "test" },
      createLimitOrder: () => sign(wallet),
      postOrder: post,
      placeLimitOrder: place,
      subscribe: vi.fn().mockRejectedValue(Error("offline")),
    };
    mocks.owners.set(wallet.tradingWalletAddress.toLowerCase(), client);
    return client;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("https://")) return Response.json({ blocked: false });
      const b = init?.body ? JSON.parse(String(init.body)) : null;
      if (!b) return Response.json({ queues: [structuredClone(q)] });
      const step = q.steps[q.cursor];
      if (b.action === "claim") {
        if (q.status !== "Running" || step.status !== "Ready")
          return Response.json({ queue: structuredClone(q), claimed: false });
        q.steps[q.cursor] = {
          ...step,
          status: "Submitting",
          attempt: crypto.randomUUID(),
          claimedAt: new Date().toISOString(),
          preSigned: b.preparedWalletIds?.includes(step.walletId) ?? false,
        };
        q.revision++;
        return Response.json({ queue: structuredClone(q), claimed: true });
      }
      if (b.action === "observe") {
        q.steps[q.cursor] = {
          ...step,
          orderId: b.orderId,
          status: filled ? "Filled" : "Open",
          filled: filled ? "90.9" : "0",
        };
        if (filled) {
          q.cursor++;
          filled = false;
          if (q.cursor === q.steps.length) q.status = "Completed";
        }
        q.revision++;
        return Response.json({ queue: structuredClone(q) });
      }
      if (b.action === "uncertain") {
        q.status = "NeedsReview";
        q.steps[q.cursor].status = "Uncertain";
        return Response.json({ queue: structuredClone(q) });
      }
      if (b.action === "stop") {
        q.status = "Stopped";
        return Response.json({ queue: structuredClone(q) });
      }
      throw Error("Unexpected action");
    }),
  );
  useOrderQueues.setState({ queues: [], error: "", loaded: false });
});
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("awaits persistent access for every queue account after reload instead of requesting fresh MetaMask signatures", async () => {
  const saved = new Map(mocks.clients);
  mocks.clients.clear();
  mocks.restore.mockImplementation(async (wallet) => {
    mocks.clients.set(
      wallet.tradingWalletAddress,
      saved.get(wallet.tradingWalletAddress),
    );
  });
  await prepareQueueOrders(q.plan);
  expect(mocks.restore).toHaveBeenCalledTimes(2);
  expect(mocks.connectOwner).not.toHaveBeenCalled();
  expect(mocks.prepared.size).toBe(0);
  mocks.restore.mockReset().mockResolvedValue(undefined);
});
it("observes session-created orders with that session even when the owner is connected", () => {
  const step = q.steps[0];
  const session = mocks.clients.get(step.address.toLowerCase()).client;
  mocks.owners.set(step.address.toLowerCase(), {
    account: { signer: "owner" },
    credentials: { key: "owner-only" },
  });
  expect(queueAuth(step, false, q.id).credentials).toBe(session.credentials);
});
it("never opens MetaMask automatically when saved queue access is missing", async () => {
  mocks.clients.clear();
  await expect(prepareQueueOrders(q.plan)).rejects.toThrow("Схема счетов");
  expect(mocks.connectOwner).not.toHaveBeenCalled();
  expect(sign).not.toHaveBeenCalled();
  expect(post).not.toHaveBeenCalled();
});
describe("Sequential runner", () => {
  it("discards unused signed authorizations when a queue is stopped", async () => {
    mocks.clients.clear();
    await prepareQueueOrders(q.plan, 0, q.plan.steps, undefined, {
      allowOwnerSignatures: true,
    });
    expect(mocks.prepared.size).toBe(2);
    await queueControl(q, "stop");
    expect(mocks.prepared.size).toBe(0);
    expect(post).not.toHaveBeenCalled();
  });
  it("pre-signs legacy owner orders without posting, then submits them after full fills without another signature", async () => {
    mocks.clients.clear();
    await prepareQueueOrders(q.plan, 0, q.plan.steps, undefined, {
      allowOwnerSignatures: true,
    });
    expect(sign).toHaveBeenCalledTimes(2);
    expect(post).not.toHaveBeenCalled();
    expect(place).not.toHaveBeenCalled();
    cleanups.push(startOrderQueueRunner(mocks.workspace));
    await vi.advanceTimersByTimeAsync(2000);
    expect(post).toHaveBeenCalledTimes(1);
    filled = true;
    window.dispatchEvent(new Event("pd-queue-change"));
    await vi.advanceTimersByTimeAsync(100);
    expect(post).toHaveBeenCalledTimes(2);
    expect(sign).toHaveBeenCalledTimes(2);
    expect(place).not.toHaveBeenCalled();
  });
  it("does not post any order if a later pre-signature is rejected", async () => {
    mocks.clients.clear();
    sign
      .mockImplementationOnce(async (wallet) => ({
        maker: wallet.tradingWalletAddress,
        tokenId: "123",
        side: "BUY",
        orderType: "GTC",
        makerAmount: "49995000",
        takerAmount: "90900000",
      }))
      .mockRejectedValueOnce({ code: 4001 });
    await expect(
      prepareQueueOrders(q.plan, 0, q.plan.steps, undefined, {
        allowOwnerSignatures: true,
      }),
    ).rejects.toThrow("отменено");
    expect(post).not.toHaveBeenCalled();
    expect(place).not.toHaveBeenCalled();
  });
  it("rejects a prepared signature after the frozen plan changes", async () => {
    mocks.clients.clear();
    await prepareQueueOrders(q.plan, 0, q.plan.steps, undefined, {
      allowOwnerSignatures: true,
    });
    q.plan.price = "0.54";
    expect(() => requireQueueSessions(q.plan)).toThrow("точную подпись");
    expect(post).not.toHaveBeenCalled();
  });
  it("posts wallet two only after a verified full fill, preserving size and price", async () => {
    cleanups.push(startOrderQueueRunner(mocks.workspace));
    await vi.advanceTimersByTimeAsync(2000);
    expect(place).toHaveBeenCalledTimes(1);
    expect(q.cursor).toBe(0);
    filled = true;
    window.dispatchEvent(new Event("pd-queue-change"));
    await vi.advanceTimersByTimeAsync(100);
    expect(place).toHaveBeenCalledTimes(2);
    expect(place.mock.calls.map((c) => c[0])).toEqual([
      { assetId: "123", side: "BUY", price: 0.55, size: 90.9 },
      { assetId: "123", side: "BUY", price: 0.55, size: 90.9 },
    ]);
  });
  it("does not duplicate a claim across two tab runners", async () => {
    cleanups.push(
      startOrderQueueRunner(mocks.workspace),
      startOrderQueueRunner(mocks.workspace),
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(place).toHaveBeenCalledTimes(1);
  });
  it("server queues are observation-only even with no browser trading sessions", async () => {
    q.execution = "server";
    mocks.clients.clear();
    cleanups.push(startOrderQueueRunner(mocks.workspace));
    await vi.advanceTimersByTimeAsync(15000);
    expect(place).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
    expect(useOrderQueues.getState().error).toBe("");
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
  });
  it("never retries an ambiguous post", async () => {
    place.mockRejectedValue(Error("network error after send"));
    cleanups.push(startOrderQueueRunner(mocks.workspace));
    await vi.advanceTimersByTimeAsync(10000);
    expect(place).toHaveBeenCalledTimes(1);
    expect(q.status).toBe("NeedsReview");
    expect(q.cursor).toBe(0);
  });
  it("refuses to start if a later wallet has no session", async () => {
    mocks.clients.delete(q.steps[1].address.toLowerCase());
    cleanups.push(startOrderQueueRunner(mocks.workspace));
    await vi.advanceTimersByTimeAsync(3000);
    expect(place).not.toHaveBeenCalled();
    expect(q.steps[0].status).toBe("Ready");
  });
  it("does not post while paused or after logout", async () => {
    q.status = "Paused";
    cleanups.push(startOrderQueueRunner(mocks.workspace));
    await vi.advanceTimersByTimeAsync(2000);
    q.status = "Running";
    mocks.epoch++;
    window.dispatchEvent(new Event("pd-queue-change"));
    await vi.advanceTimersByTimeAsync(3000);
    expect(place).not.toHaveBeenCalled();
  });
});
