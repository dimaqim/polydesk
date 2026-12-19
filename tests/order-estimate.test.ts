import { describe, expect, it } from "vitest";
import { seed as seedWorkspace, uid, levels } from "./fixtures/workspace";
import {
  cancelOrders,
  createWallet,
  estimateOrder as execute,
  simulate,
  transfer,
} from "../src/domain/order-estimate";
import {
  available,
  findMarket,
  portfolio,
  reserved,
  walletStats,
} from "../src/domain/portfolio";
import { migrate } from "../src/domain/persistence";
import type { OrderRequest, State } from "../src/domain/types";
function seed() {
  const s = seedWorkspace();
  s.orders = [];
  return s;
}
function request(p: Partial<OrderRequest> = {}): OrderRequest {
  return {
    id: uid(),
    marketId: "btc",
    outcomeId: "yes",
    side: "Buy",
    type: "Market",
    tif: "FAK",
    limitPrice: 0.6,
    maxPrice: 0.99,
    slippage: 10,
    allocations: [{ walletId: "w1", amount: 20 }],
    ...p,
  };
}
const total = (s: State) =>
  s.treasury + s.wallets.reduce((n, w) => n + w.cash, 0);
describe("Demo execution and portfolio accounting", () => {
  it("allows public live and upcoming markets, honors paused and closed states", () => {
    for (const upcoming of [false, true]) {
      const s = seed();
      Object.assign(s.markets[0], {
        source: "polymarket",
        ends: upcoming ? "2099-12-01T00:00:00Z" : "2020-01-01T00:00:00Z",
        status: "Open",
        acceptingOrders: true,
      });
      const result = execute(s, request());
      expect(result.orders[0].filled).toBeGreaterThan(0);
      s.markets[0].acceptingOrders = false;
      expect(execute(s, request()).orders[0].reason).toContain("приостановлен");
      s.markets[0].status = "Closed";
      expect(execute(s, request()).orders[0].reason).toBe("Market is closed.");
    }
  });
  it("derives a single consistent equity and PnL from wallet balances and positions", () => {
    const s = seed();
    const p = portfolio(s);
    expect(p.equity).toBeCloseTo(
      s.wallets.reduce((n, w) => n + walletStats(s, w.id).equity, 0),
      6,
    );
    expect(p.available + p.exposure).toBeCloseTo(p.equity, 6);
    expect(p.positions).toBe(8);
  });
  it("market buy creates fills, updates cash, average entry, position and journal", () => {
    const s = seed();
    const r = request();
    const next = execute(s, r);
    const o = next.orders[0];
    expect(o.status).toBe("Filled");
    expect(o.fee).toBeGreaterThan(0);
    expect(o.fills.length).toBe(1);
    expect(next.wallets[0].cash).toBeCloseTo(s.wallets[0].cash - 20, 5);
    expect(next.positions.find((p) => p.id === "p0")!.quantity).toBeGreaterThan(
      4200,
    );
    expect(next.activity.some((a) => a.ref === o.id)).toBe(true);
    expect(s.orders).toHaveLength(0);
  });
  it("uses shared finite order book liquidity across the wallet batch", () => {
    const s = seed();
    s.markets[0].outcomes[0].asks = [{ price: 0.65, quantity: 100 }];
    const next = execute(
      s,
      request({
        allocations: [
          { walletId: "w1", amount: 40 },
          { walletId: "w2", amount: 40 },
        ],
      }),
    );
    const rows = next.orders;
    expect(rows.find((o) => o.walletId === "w1")!.status).toBe("Filled");
    expect(rows.find((o) => o.walletId === "w2")!.status).toBe("Partial");
    expect(rows.reduce((n, o) => n + o.filled, 0)).toBeCloseTo(100, 5);
    expect(rows.find((o) => o.walletId === "w2")!.active).toBe(false);
  });
  it("FOK rejects without consuming liquidity when total budget cannot execute", () => {
    const s = seed();
    s.markets[0].outcomes[0].asks = [{ price: 0.65, quantity: 10 }];
    const n = execute(s, request({ tif: "FOK" }));
    expect(n.orders[0].status).toBe("Rejected");
    expect(n.orders[0].fills).toHaveLength(0);
    expect(n.wallets[0].cash).toBe(s.wallets[0].cash);
    expect(n.markets[0].outcomes[0].asks[0].quantity).toBe(10);
  });
  it("FOK fills a market buy budget across multiple price levels", () => {
    const n = execute(
      seed(),
      request({ tif: "FOK", allocations: [{ walletId: "w1", amount: 120 }] }),
    );
    expect(n.orders[0].status).toBe("Filled");
    expect(n.orders[0].fills.length).toBeGreaterThan(1);
    expect(n.orders[0].remaining).toBe(0);
  });
  it("resting GTC reserves funds; cancellation releases precisely the remainder", () => {
    const s = seed();
    const r = request({ type: "Limit", tif: "GTC", limitPrice: 0.4 });
    const n = execute(s, r);
    const o = n.orders[0];
    expect(o.status).toBe("Open");
    expect(o.filled).toBe(0);
    expect(reserved(n, "w1")).toBeCloseTo(20, 5);
    expect(available(n, "w1")).toBeCloseTo(s.wallets[0].cash - 20, 5);
    expect(n.wallets[0].cash).toBe(s.wallets[0].cash);
    const c = cancelOrders(n, [o.id]);
    expect(reserved(c, "w1")).toBe(0);
    expect(c.orders[0].status).toBe("Cancelled");
  });
  it("partially fills an aggressive limit and reserves only unfilled shares", () => {
    const s = seed();
    s.markets[0].outcomes[0].asks = [{ price: 0.65, quantity: 10 }];
    const n = execute(
      s,
      request({ type: "Limit", tif: "GTC", limitPrice: 0.65 }),
    );
    expect(n.orders[0].status).toBe("Partial");
    expect(n.orders[0].active).toBe(true);
    expect(n.orders[0].remaining).toBeGreaterThan(0);
    expect(available(n, "w1")).toBeCloseTo(s.wallets[0].cash - 20, 5);
    const c = cancelOrders(n, [n.orders[0].id]);
    expect(available(c, "w1")).toBeCloseTo(s.wallets[0].cash - 6.513, 5);
  });
  it("honors the worst permitted price", () => {
    const n = execute(seed(), request({ maxPrice: 0.64 }));
    expect(n.orders[0].filled).toBe(0);
    expect(n.orders[0].status).toBe("Cancelled");
  });
  it("returns independent rejection for an underfunded wallet", () => {
    const s = seed();
    s.wallets[1].cash = 5;
    const n = execute(
      s,
      request({
        allocations: [
          { walletId: "w1", amount: 20 },
          { walletId: "w2", amount: 20 },
        ],
      }),
    );
    expect(n.orders.find((o) => o.walletId === "w1")!.status).toBe("Filled");
    expect(n.orders.find((o) => o.walletId === "w2")!.status).toBe("Rejected");
  });
  it("enforces configured risk limits", () => {
    const s = seed();
    s.settings.maxOrder = 10;
    const n = execute(s, request());
    expect(n.orders[0].status).toBe("Rejected");
    expect(n.orders[0].reason).toContain("Risk");
  });
  it("prevents duplicate execution of one batch request", () => {
    const r = request();
    const n = execute(seed(), r);
    expect(execute(n, r)).toBe(n);
  });
  it("validates GTD expiration and expires orders when evaluated", () => {
    expect(() =>
      execute(seed(), request({ type: "Limit", tif: "GTD" })),
    ).toThrow("expiration");
    const r = request({
      type: "Limit",
      tif: "GTD",
      expires: new Date(Date.now() + 3600e3).toISOString(),
      limitPrice: 0.3,
    });
    const n = execute(seed(), r);
    n.orders[0].expires = new Date(Date.now() - 1e3).toISOString();
    const moved = simulate(n, "btc", "yes", 0.5);
    expect(moved.orders[0].status).toBe("Expired");
    expect(reserved(moved, "w1")).toBe(0);
  });
  it("market sell realizes PnL, reduces shares and updates cash", () => {
    const s = seed();
    const n = execute(
      s,
      request({
        side: "Sell",
        maxPrice: 0.01,
        allocations: [{ walletId: "w1", amount: 40 }],
      }),
    );
    expect(n.orders[0].status).toBe("Filled");
    expect(n.positions[0].quantity).toBe(4160);
    expect(n.wallets[0].cash).toBeGreaterThan(s.wallets[0].cash);
    expect(n.wallets[0].realized).toBeGreaterThan(s.wallets[0].realized);
  });
  it("does not sell shares already reserved by a limit exit", () => {
    const s = seed();
    const n = execute(
      s,
      request({
        side: "Sell",
        type: "Limit",
        tif: "GTC",
        limitPrice: 0.9,
        allocations: [{ walletId: "w1", amount: 4200 }],
      }),
    );
    expect(n.orders[0].active).toBe(true);
    const next = execute(
      n,
      request({
        side: "Sell",
        maxPrice: 0.01,
        allocations: [{ walletId: "w1", amount: 1 }],
      }),
    );
    expect(next.orders[0].status).toBe("Rejected");
  });
  it("price move fills pending limits and keeps market outcomes normalized", () => {
    const n = execute(
      seed(),
      request({ type: "Limit", tif: "GTC", limitPrice: 0.43 }),
    );
    const moved = simulate(n, "btc", "yes", 0.42);
    expect(moved.orders[0].status).toBe("Filled");
    expect(reserved(moved, "w1")).toBe(0);
    expect(
      moved.markets[0].outcomes.reduce((n, o) => n + o.price, 0),
    ).toBeCloseTo(1, 6);
  });
  it("rejects disabled wallets and malformed amounts", () => {
    const s = seed();
    s.wallets[0].enabled = false;
    expect(execute(s, request()).orders[0].status).toBe("Rejected");
    for (const amount of [NaN, -1, 0, Infinity])
      expect(() =>
        execute(seed(), request({ allocations: [{ walletId: "w1", amount }] })),
      ).toThrow();
  });
});
describe("Funding, automation and local persistence", () => {
  it("moves money between Treasury and wallets without changing combined cash", () => {
    const s = seed();
    const r = {
      id: uid(),
      direction: "Deposit" as const,
      allocations: s.wallets.map((w) => ({ walletId: w.id, amount: 50 })),
    };
    const n = transfer(s, r);
    expect(n.treasury).toBe(s.treasury - 250);
    expect(total(n)).toBeCloseTo(total(s), 6);
    expect(n.funding).toHaveLength(5);
    const back = transfer(n, { ...r, id: uid(), direction: "Withdrawal" });
    expect(back.treasury).toBe(s.treasury);
    expect(back.wallets[0].cash).toBe(s.wallets[0].cash);
    expect(transfer(n, r)).toBe(n);
  });
  it("withdrawals cannot consume order reservations", () => {
    const n = execute(
      seed(),
      request({
        type: "Limit",
        tif: "GTC",
        limitPrice: 0.4,
        allocations: [{ walletId: "w1", amount: 8000 }],
      }),
    );
    const t = transfer(n, {
      id: uid(),
      direction: "Withdrawal",
      allocations: [{ walletId: "w1", amount: 500 }],
    });
    expect(t.funding[0].status).toBe("Rejected");
  });
  it("funding returns per-recipient results when Treasury runs out", () => {
    const s = seed();
    s.treasury = 75;
    const n = transfer(s, {
      id: uid(),
      direction: "Deposit",
      allocations: [
        { walletId: "w1", amount: 50 },
        { walletId: "w2", amount: 50 },
      ],
    });
    expect(n.funding.filter((f) => f.status === "Completed")).toHaveLength(1);
    expect(n.funding.filter((f) => f.status === "Rejected")).toHaveLength(1);
    expect(n.treasury).toBe(25);
  });
  it("automation fires only once and creates linked orders and activity", () => {
    const s = seed();
    s.rules = [
      {
        id: "r1",
        name: "Entry",
        marketId: "btc",
        outcomeId: "yes",
        side: "Buy",
        trigger: "Price below",
        threshold: 0.42,
        wallets: ["w1", "w2"],
        amount: 20,
        enabled: true,
        fired: false,
        created: new Date().toISOString(),
        orderType: "Market",
        limitPrice: 0.42,
        maxSpread: 0.05,
        minLiquidity: 0,
        history: [],
      },
    ];
    const n = simulate(s, "btc", "yes", 0.42);
    expect(n.rules[0].fired).toBe(true);
    expect(n.rules[0].enabled).toBe(false);
    expect(n.orders).toHaveLength(2);
    expect(n.activity.some((a) => a.type === "Automation Triggered")).toBe(
      true,
    );
    expect(simulate(n, "btc", "yes", 0.41).orders).toHaveLength(2);
  });
  it("round trips valid state and rejects corrupt versions and references", () => {
    const n = execute(seed(), request());
    expect(migrate(JSON.parse(JSON.stringify(n)))).toEqual(n);
    expect(() => migrate({ schemaVersion: 999 })).toThrow();
    const invalid = seed();
    invalid.positions[0].walletId = "missing";
    expect(() => migrate(invalid)).toThrow("Unknown wallet");
  });
  it("supports fifty unique wallets with stable identifiers and zero new funds", () => {
    let s = seed();
    const initial = portfolio(s).equity;
    for (let i = 5; i < 50; i++)
      s = createWallet(s, `0x${i.toString(16).padStart(40, "0")}`);
    expect(s.wallets).toHaveLength(50);
    expect(new Set(s.wallets.map((w) => w.tradingWalletAddress)).size).toBe(50);
    expect(portfolio(s).equity).toBe(initial);
    expect(migrate(s).wallets).toHaveLength(50);
  });
  it("only resolves supported Polymarket URLs without inventing prices", () => {
    const s = seed();
    expect(
      findMarket(`https://polymarket.com/event/${s.markets[0].slug}`, s).id,
    ).toBe("btc");
    expect(() => findMarket("https://polymarket.com/event/unknown", s)).toThrow(
      "Polymarket",
    );
    expect(() => findMarket("https://example.com/event/x", s)).toThrow(
      "Polymarket",
    );
  });
});

describe("Integrated seed and historical valuations", () => {
  it("starts with funded reservations and traceable historical fills", () => {
    const s = seedWorkspace();
    expect(s.orders.filter((o) => o.active)).toHaveLength(3);
    for (const p of s.positions)
      for (const f of p.fills)
        expect(
          s.orders.some(
            (o) => o.id === f.orderId && o.fills.some((x) => x.id === f.id),
          ),
        ).toBe(true);
    const totals = portfolio(s);
    expect(
      totals.available +
        totals.exposure +
        s.wallets.reduce((n, w) => n + reserved(s, w.id), 0),
    ).toBeCloseTo(totals.equity, 5);
    expect(() => migrate(s)).not.toThrow();
  });
  it("values every historical point from the same market observations and positions", () => {
    const s = seedWorkspace();
    const cash = s.wallets.reduce((n, w) => n + w.cash, 0);
    for (const [i, snapshot] of s.snapshots.entries()) {
      const value = s.positions.reduce(
        (n, p) =>
          n +
          p.quantity *
            s.markets
              .find((m) => m.id === p.marketId)!
              .outcomes.find((o) => o.id === p.outcomeId)!.history[i].value,
        0,
      );
      expect(snapshot.equity).toBeCloseTo(cash + value, 5);
    }
    for (const m of s.markets)
      for (let i = 0; i < m.outcomes[0].history.length; i++)
        expect(
          m.outcomes.reduce((n, o) => n + o.history[i].value, 0),
        ).toBeCloseTo(1, 5);
    const hourly = s.markets[0].outcomes[0].history
      .slice(-25)
      .map((p) => p.value);
    expect(new Set(hourly).size).toBeGreaterThan(10);
  });
  it("keeps pending-order fee reservations stable after default fee changes", () => {
    const s = execute(
      seed(),
      request({ type: "Limit", tif: "GTC", limitPrice: 0.4 }),
    );
    const before = reserved(s, "w1");
    s.settings.feeBps = 50;
    expect(reserved(s, "w1")).toBe(before);
    const n = simulate(s, "btc", "yes", 0.39);
    expect(n.orders[0].status).toBe("Filled");
    expect(n.orders[0].feeBps).toBe(20);
  });
  it("supports a one-shot percentage exit rule", () => {
    const s = seed();
    s.rules = [
      {
        id: "percentage-rule",
        name: "Reduce one percent",
        marketId: "btc",
        outcomeId: "yes",
        side: "Sell",
        sizing: "Position %",
        trigger: "Price above",
        threshold: 0.7,
        wallets: ["w1"],
        amount: 1,
        enabled: true,
        fired: false,
        created: new Date().toISOString(),
        orderType: "Market",
        limitPrice: 0.8,
        maxSpread: 0.05,
        minLiquidity: 0,
        history: [],
      },
    ];
    const n = simulate(s, "btc", "yes", 0.71);
    expect(n.positions[0].quantity).toBe(4158);
    expect(n.rules[0].fired).toBe(true);
  });
  it("supports deadline cancellation of pending entries", () => {
    const s = execute(
      seed(),
      request({ type: "Limit", tif: "GTC", limitPrice: 0.2 }),
    );
    s.rules = [
      {
        id: "cancel-rule",
        name: "Cancel expired entries",
        marketId: "btc",
        outcomeId: "yes",
        side: "Buy",
        action: "Cancel entries",
        trigger: "Time reached",
        threshold: Date.now() - 1000,
        wallets: ["w1"],
        amount: 1,
        enabled: true,
        fired: false,
        created: new Date().toISOString(),
        orderType: "Market",
        limitPrice: 0.2,
        maxSpread: 0.05,
        minLiquidity: 0,
        history: [],
      },
    ];
    const n = simulate(s, "btc", "yes", 0.64);
    expect(n.orders[0].status).toBe("Cancelled");
    expect(reserved(n, "w1")).toBe(0);
  });
});

describe("Boundary amounts and finite books", () => {
  it("never duplicates price levels at probability boundaries", () => {
    for (const p of [0.01, 0.02, 0.5, 0.98, 0.99])
      for (const side of ["bids", "asks"] as const) {
        const book = levels(p, side);
        expect(new Set(book.map((l) => l.price)).size).toBe(book.length);
        expect(book.every((l) => l.price >= 0.01 && l.price <= 0.99)).toBe(
          true,
        );
      }
  });
  it("rejects sub-cent buys instead of reporting zero-cost fills", () => {
    const n = execute(
      seed(),
      request({ allocations: [{ walletId: "w1", amount: 0.0000001 }] }),
    );
    expect(n.orders[0].status).toBe("Rejected");
    expect(n.orders[0].fills).toHaveLength(0);
  });
  it("rejects sub-precision funding and never permits a negative treasury", () => {
    const s = seed();
    s.treasury = 1;
    expect(() =>
      transfer(s, {
        id: uid(),
        direction: "Deposit",
        allocations: [{ walletId: "w1", amount: 0.00000001 }],
      }),
    ).toThrow();
    const n = transfer(s, {
      id: uid(),
      direction: "Deposit",
      allocations: [{ walletId: "w1", amount: 1.000001 }],
    });
    expect(n.funding[0].status).toBe("Rejected");
    expect(n.treasury).toBe(1);
  });
});
