import { describe, it, expect } from "vitest";
import type { OpenOrder } from "@polymarket/client";
import {
  queueLimit,
  queueSize,
  observeQueueOrder,
  type OrderQueue,
} from "../src/domain/order-queue";
const address = "0x1111111111111111111111111111111111111111";
function queue(): OrderQueue {
  const step = {
    walletId: "one",
    name: "One",
    address,
    owner: address,
    budget: "50",
    size: "90.9",
    spend: "49.995",
    status: "Open" as const,
    attempt: crypto.randomUUID(),
    claimedAt: "2026-11-29T10:00:00.000Z",
    orderId: "order-one",
  };
  return {
    id: crypto.randomUUID(),
    workspace_id: "ws",
    plan: {
      id: "id",
      user: "u",
      workspace: "ws",
      expires: 1,
      marketId: "m",
      marketName: "Match",
      outcomeId: "o",
      outcomeName: "Team",
      assetId: "123",
      price: "0.55",
      requestedPrice: "0.55555556",
      tick: 0.01,
      steps: [step, { ...step, walletId: "two", status: "Ready" }],
    },
    steps: [step, { ...step, walletId: "two", status: "Ready" }],
    cursor: 0,
    status: "Running",
    revision: 1,
    created_at: "2026-11-29T10:00:00.000Z",
    updated_at: "2026-11-29T10:00:00.000Z",
  };
}
const order = (patch: Record<string, string | undefined> = {}) =>
  ({
    id: "order-one",
    makerAddress: address,
    assetId: "123",
    side: "BUY",
    price: "0.55",
    originalSize: "90.9",
    sizeMatched: "0",
    orderType: "GTC",
    status: "LIVE",
    createdAt: "2026-11-29T10:00:01.000Z",
    ...patch,
  }) as OpenOrder;
describe("Frozen sequential limits", () => {
  it("rounds odds 1.8 down to the actual tick and never exceeds a $50 budget", () => {
    const price = queueLimit((1 / 1.8).toFixed(8), 0.01);
    expect(price).toBe("0.55");
    expect(queueSize("50", price, 5)).toEqual({
      size: "90.9",
      spend: "49.995",
    });
  });
  it("supports fine and half ticks with exact arithmetic", () => {
    expect(queueLimit("0.55555556", 0.0001)).toBe("0.5555");
    expect(queueLimit("0.557", 0.0025)).toBe("0.555");
    expect(queueSize("0.3", "0.1", 1)).toEqual({ size: "3", spend: "0.3" });
  });
  it("fits a 4 pUSD limit budget at 79 cents into the venue's two-decimal share precision", () => {
    expect(queueSize("4", "0.79", 5)).toEqual({
      size: "5.06",
      spend: "3.9974",
    });
  });
  it("rejects invalid, untradeable and below-minimum plans", () => {
    for (const price of ["0", "1", ".009", "NaN", "-0.5"])
      expect(() => queueLimit(price, 0.01)).toThrow();
    expect(() => queueSize("1", "0.55", 5)).toThrow("Минимальная");
    expect(() => queueSize("NaN", "0.55", 5)).toThrow();
  });
  it("waits on zero and partial fills; MATCHED alone cannot advance", () => {
    expect(observeQueueOrder(queue(), order()).cursor).toBe(0);
    expect(
      observeQueueOrder(queue(), order({ sizeMatched: "50" })).steps[0].status,
    ).toBe("Partial");
    expect(
      observeQueueOrder(
        queue(),
        order({ status: "MATCHED", sizeMatched: "50" }),
      ).cursor,
    ).toBe(0);
  });
  it("advances exactly one step after a fully matched venue order at the frozen price", () => {
    const q = queue(),
      next = observeQueueOrder(
        q,
        order({ status: "MATCHED", sizeMatched: "90.9" }),
      );
    expect(next.cursor).toBe(1);
    expect(next.status).toBe("Running");
    expect(next.steps[1].status).toBe("Ready");
    expect(next.steps[0].status).toBe("Filled");
  });
  it("never advances a cancelled or expired partially filled order", () => {
    for (const status of ["CANCELED", "EXPIRED"]) {
      const next = observeQueueOrder(
        queue(),
        order({ status, sizeMatched: "50" }),
      );
      expect(next.cursor).toBe(0);
      expect(next.status).toBe("NeedsReview");
    }
  });
  it("keeps a pause even after the active order fills, and finalizes cancellation while stopping", () => {
    const q = queue();
    q.status = "Paused";
    expect(
      observeQueueOrder(q, order({ status: "MATCHED", sizeMatched: "90.9" }))
        .status,
    ).toBe("Paused");
    q.status = "Stopping";
    const next = observeQueueOrder(q, order({ status: "CANCELED" }));
    expect(next.status).toBe("Stopped");
    expect(next.cursor).toBe(0);
  });
  it("recovers uncertainty to a deliberate pause", () => {
    const q = queue();
    q.status = "NeedsReview";
    q.steps[0].status = "Uncertain";
    expect(observeQueueOrder(q, order()).status).toBe("Paused");
  });
  it("rejects a different maker, asset, price, quantity, order type, stale order or ID", () => {
    for (const change of [
      { makerAddress: "0x2222" },
      { assetId: "456" },
      { price: "0.56" },
      { originalSize: "100" },
      { orderType: "GTD" },
      { createdAt: "2026-11-29T09:00:00Z" },
      { id: "other" },
      { side: "SELL" },
    ])
      expect(() => observeQueueOrder(queue(), order(change))).toThrow(
        "не совпадает",
      );
  });
  it("refuses a fill regression and never changes the frozen plan", () => {
    const q = queue();
    q.steps[0].filled = "50";
    const plan = JSON.stringify(q.plan);
    expect(() => observeQueueOrder(q, order({ sizeMatched: "49" }))).toThrow(
      "более старый",
    );
    expect(JSON.stringify(q.plan)).toBe(plan);
  });
  it("binds pre-signed legacy orders to the plan issue time instead of a later claim time", () => {
    const q = queue();
    q.steps[0].preSigned = true;
    q.plan.issuedAt = "2026-11-29T09:59:00.000Z";
    expect(
      observeQueueOrder(
        q,
        order({
          createdAt: "2026-11-29T09:59:30.000Z",
          status: "MATCHED",
          sizeMatched: "90.9",
        }),
      ).cursor,
    ).toBe(1);
    expect(() =>
      observeQueueOrder(q, order({ createdAt: "2026-11-29T09:58:00.000Z" })),
    ).toThrow("не совпадает");
  });
});
it("runs twenty distinct accounts in order and never advances on a partial execution", () => {
  let q = queue();
  q.steps = Array.from({ length: 20 }, (_, i) => ({
    ...q.steps[0],
    walletId: `wallet-${i}`,
    address: `0x${String(i + 1).padStart(40, "0")}`,
    owner: `0x${String(i + 1).padStart(40, "0")}`,
    name: `Account ${i + 1}`,
    orderId: `order-${i}`,
    status: i === 0 ? ("Open" as const) : ("Ready" as const),
  }));
  q.plan.steps = structuredClone(q.steps);
  for (let i = 0; i < 20; i++) {
    q.steps[i] = {
      ...q.steps[i],
      status: "Open",
      attempt: crypto.randomUUID(),
      claimedAt: "2026-11-29T10:00:00.000Z",
    };
    const current = order({
      id: `order-${i}`,
      makerAddress: q.steps[i].address,
      sizeMatched: "45",
      status: "MATCHED",
    });
    const partial = observeQueueOrder(q, current);
    expect(partial.cursor).toBe(i);
    q = { ...q, ...partial };
    const next = observeQueueOrder(
      q,
      order({
        id: `order-${i}`,
        makerAddress: q.steps[i].address,
        sizeMatched: "90.9",
        status: "MATCHED",
      }),
    );
    expect(next.cursor).toBe(i + 1);
    q = { ...q, ...next };
    expect(q.steps.filter((s) => s.status === "Filled")).toHaveLength(i + 1);
  }
  expect(q.status).toBe("Completed");
});
it("rejects an impossible limit overfill before it can advance or produce an invalid stored order", () => {
  expect(() =>
    observeQueueOrder(queue(), order({ status: "MATCHED", sizeMatched: "91" })),
  ).toThrow("объём выше");
});
