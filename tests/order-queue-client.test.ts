import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import type { SecureClient } from "@polymarket/client";
import type { OrderQueue } from "../src/domain/order-queue";
const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  epoch: 0,
  workspace: "workspace",
  clients: new Map(),
}));
vi.mock("../src/domain/store", () => ({
  useWorkspace: {
    getState: () => ({ workspaceId: mocks.workspace, refresh: mocks.refresh }),
  },
}));
vi.mock("../src/domain/wallet-sessions", () => ({
  tradingClients: mocks.clients,
  ownerClients: new Map(),
  walletSessionEpoch: () => mocks.epoch,
}));
vi.mock("@polymarket/client", () => ({ OrderSide: { BUY: "BUY" } }));
import {
  startOrderQueueRunner,
  useOrderQueues,
} from "../src/domain/order-queue-client";
let q: OrderQueue,
  filled = false;
let cleanups: (() => void)[] = [];
const place = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.refresh.mockResolvedValue(undefined);
  mocks.clients.clear();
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
describe("Sequential runner", () => {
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
