import { describe, it, expect, vi } from "vitest";
import type { OpenOrder, SignedOrder } from "@polymarket/client";
import {
  processBackgroundQueue,
  QueueHalt,
  type BackgroundQueuePorts,
  type QueueSubmission,
} from "../src/domain/background-queue";
import type { OrderQueue } from "../src/domain/order-queue";
const address = "0x1111111111111111111111111111111111111111";
function scenario() {
  let q: OrderQueue = {
    id: "queue",
    workspace_id: "ws",
    execution: "server",
    cursor: 0,
    status: "Running",
    revision: 0,
    created_at: "2026-12-19T00:00:00Z",
    updated_at: "2026-12-19T00:00:00Z",
    plan: {
      id: "queue",
      workspace: "ws",
      user: "user",
      expires: 0,
      marketId: "m",
      marketName: "Match",
      outcomeId: "a",
      outcomeName: "A",
      assetId: "123",
      price: "0.5",
      requestedPrice: "0.5",
      tick: 0.01,
      steps: [],
    },
    steps: Array.from({ length: 20 }, (_, i) => ({
      walletId: String(i),
      name: String(i),
      address,
      owner: address,
      budget: "5",
      size: "10",
      spend: "5",
      status: "Ready",
    })),
  };
  q.plan.steps = structuredClone(q.steps);
  let current: QueueSubmission | null = null,
    venue: OpenOrder | null = null,
    average = 0,
    now = Date.parse("2026-12-19T00:01:00Z");
  const signed = {
    salt: "123",
    signature: "0xsignature",
  } as unknown as SignedOrder;
  const ports: BackgroundQueuePorts = {
    now: () => now,
    prepare: vi.fn(async () => ({
      orderId: `id-${q.cursor}`,
      order: signed,
      signer: address,
      attempts: 0,
    })),
    persist: vi.fn(async (old, p) => {
      if (old.revision !== q.revision || q.status !== "Running") return null;
      current = p;
      q = {
        ...q,
        revision: q.revision + 1,
        steps: q.steps.map((s, i) =>
          i === q.cursor
            ? {
                ...s,
                status: "Submitting",
                orderId: p.orderId,
                attempt: crypto.randomUUID(),
                claimedAt: new Date(now).toISOString(),
              }
            : s,
        ),
      };
      return q;
    }),
    submission: async () => current,
    fetchOrder: vi.fn(async () => venue),
    confirmedAverage: async () => average,
    mayPost: vi.fn(async () => {
      if (q.status !== "Running") return false;
      current = {
        ...current!,
        attempts: current!.attempts + 1,
        lastPostedAt: new Date(now).toISOString(),
      };
      return true;
    }),
    post: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
    save: vi.fn(async (old, p) => {
      if (old.revision !== q.revision) return null;
      q = { ...q, ...p, revision: q.revision + 1 };
      return q;
    }),
  };
  return {
    ports,
    get q() {
      return q;
    },
    set q(v: OrderQueue) {
      q = v;
    },
    get submission() {
      return current;
    },
    advanceTime: () => {
      now += 31000;
    },
    found: (filled = "0", status = "LIVE", confirmed = 0) => {
      venue = {
        id: `id-${q.cursor}`,
        makerAddress: address,
        assetId: "123",
        side: "BUY",
        orderType: "GTC",
        price: "0.5",
        originalSize: "10",
        sizeMatched: filled,
        status,
        createdAt: new Date(now).toISOString(),
      } as OpenOrder;
      average = confirmed;
    },
    resetVenue: () => {
      venue = null;
      current = null;
      average = 0;
    },
  };
}
describe("durable background limit queue", () => {
  it("recovers after a lost POST response using the same saved ID and signature", async () => {
    const s = scenario();
    vi.mocked(s.ports.post).mockRejectedValueOnce(Error("Lost response"));
    await expect(processBackgroundQueue(s.q, s.ports)).rejects.toThrow();
    const saved = s.submission;
    s.advanceTime();
    await processBackgroundQueue(s.q, s.ports);
    expect(s.ports.prepare).toHaveBeenCalledTimes(1);
    expect(vi.mocked(s.ports.post).mock.calls[1][1].order).toBe(saved!.order);
    expect(vi.mocked(s.ports.post).mock.calls[1][1].orderId).toBe(
      saved!.orderId,
    );
  });
  it("does not re-post an accepted order after a worker restart", async () => {
    const s = scenario();
    await processBackgroundQueue(s.q, s.ports);
    s.found();
    s.advanceTime();
    await processBackgroundQueue(s.q, s.ports);
    expect(s.ports.post).toHaveBeenCalledTimes(1);
    expect(s.ports.prepare).toHaveBeenCalledTimes(1);
  });
  it("partial fills and unconfirmed settlement cannot advance the next wallet", async () => {
    const s = scenario();
    await processBackgroundQueue(s.q, s.ports);
    s.found("4", "LIVE", 0.5);
    await processBackgroundQueue(s.q, s.ports);
    expect(s.q.cursor).toBe(0);
    s.found("10", "MATCHED", 0);
    await processBackgroundQueue(s.q, s.ports);
    expect(s.q.cursor).toBe(0);
    expect(s.q.steps[0].status).toBe("Settling");
    s.found("10", "MATCHED", 0.5);
    await processBackgroundQueue(s.q, s.ports);
    expect(s.q.cursor).toBe(1);
    expect(s.q.steps[1].status).toBe("Ready");
    expect(s.ports.post).toHaveBeenCalledTimes(1);
  });
  it("runs 20 accounts in sequence from database state without browser globals", async () => {
    const s = scenario();
    for (let i = 0; i < 20; i++) {
      expect(s.q.cursor).toBe(i);
      await processBackgroundQueue(s.q, s.ports);
      s.found("10", "MATCHED", 0.5);
      await processBackgroundQueue(s.q, s.ports);
      s.resetVenue();
    }
    expect(s.q.status).toBe("Completed");
    expect(s.ports.prepare).toHaveBeenCalledTimes(20);
    expect(s.ports.post).toHaveBeenCalledTimes(20);
  });
  it("a concurrent pause prevents the prepared order from being claimed or posted", async () => {
    const s = scenario();
    vi.mocked(s.ports.persist).mockImplementation(async () => null);
    await processBackgroundQueue(s.q, s.ports);
    expect(s.ports.post).not.toHaveBeenCalled();
  });
  it("a stop after persistence but before first POST never places that order", async () => {
    const s = scenario();
    vi.mocked(s.ports.mayPost).mockResolvedValue(false);
    await processBackgroundQueue(s.q, s.ports);
    s.q = { ...s.q, status: "Stopping" };
    await processBackgroundQueue(s.q, s.ports);
    expect(s.ports.post).not.toHaveBeenCalled();
    expect(s.q.status).toBe("Stopped");
  });
  it("pause can observe a confirmed fill but never starts the next account", async () => {
    const s = scenario();
    await processBackgroundQueue(s.q, s.ports);
    s.q = { ...s.q, status: "Paused" };
    s.found("10", "MATCHED", 0.5);
    await processBackgroundQueue(s.q, s.ports);
    expect(s.q.cursor).toBe(1);
    expect(s.q.status).toBe("Paused");
    await processBackgroundQueue(s.q, s.ports);
    expect(s.ports.post).toHaveBeenCalledTimes(1);
  });
  it("cancellation and expiry require review instead of skipping an account", async () => {
    for (const state of ["CANCELED", "EXPIRED"]) {
      const s = scenario();
      await processBackgroundQueue(s.q, s.ports);
      s.found("2", state, 0.5);
      await processBackgroundQueue(s.q, s.ports);
      expect(s.q.cursor).toBe(0);
      expect(s.q.status).toBe("NeedsReview");
    }
  });
  it("bounds retries; never generates a fresh order after repeated missing responses", async () => {
    const s = scenario();
    for (let i = 0; i < 3; i++) {
      await processBackgroundQueue(s.q, s.ports);
      s.advanceTime();
    }
    await expect(processBackgroundQueue(s.q, s.ports)).rejects.toBeInstanceOf(
      QueueHalt,
    );
    expect(s.ports.prepare).toHaveBeenCalledTimes(1);
    expect(s.ports.post).toHaveBeenCalledTimes(3);
  });
  it("does not retry on 404 immediately after the first POST", async () => {
    const s = scenario();
    await processBackgroundQueue(s.q, s.ports);
    await processBackgroundQueue(s.q, s.ports);
    expect(s.ports.post).toHaveBeenCalledTimes(1);
  });
});
