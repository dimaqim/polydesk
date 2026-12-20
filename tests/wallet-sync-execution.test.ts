import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  admin: vi.fn(),
  snapshot: vi.fn(),
  trades: vi.fn(),
  order: vi.fn(),
  positions: vi.fn(),
  previous: vi.fn(),
  pages: vi.fn(),
  warning: vi.fn(),
  wallet: vi.fn(),
  market: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/server", () => ({
  authenticatedSupabase: mocks.auth,
}));
vi.mock("../src/lib/supabase/admin", () => ({ adminSupabase: mocks.admin }));
vi.mock("../src/lib/polygon", () => ({
  polygonClient: () => ({ readContract: async () => 3100000n }),
}));
vi.mock("@polymarket/client", async (original) => ({
  ...(await original<typeof import("@polymarket/client")>()),
  createPublicClient: () => ({
    listPositions: ({ status }: { status: string }) => ({
      async *[Symbol.asyncIterator]() {
        yield { items: status === "OPEN" ? mocks.positions() : [] };
      },
    }),
  }),
  createSecureClient: async () => ({
    account: { walletType: 3, signerType: "OWNER" },
    listWalletOpenOrders: () => ({
      async *[Symbol.asyncIterator]() {
        for (const items of mocks.pages()) yield { items };
      },
    }),
    fetchOrder: mocks.order,
    listAccountTrades: () => ({
      async *[Symbol.asyncIterator]() {
        yield { items: await mocks.trades() };
      },
    }),
  }),
}));
import { POST } from "../src/app/api/wallets/sync/route";
const address = "0x1111111111111111111111111111111111111111";
const orderId = "verified-order";
const venueOrder = {
  makerAddress: address,
  id: orderId,
  assetId: "asset",
  side: "BUY",
  price: "0.11",
  originalSize: "36.36",
  sizeMatched: "36.36",
  status: "MATCHED",
  orderType: "GTC",
  createdAt: "2026-11-29T23:52:05Z",
};
beforeEach(() => {
  vi.clearAllMocks();
  const wallet = {
    id: "wallet",
    workspace_id: "workspace",
    address,
    signer_address: address,
  };
  mocks.wallet.mockReturnValue(wallet);
  mocks.market.mockReturnValue({
    id: "market",
    status: "Open",
    outcomes: [{ id: "down", tokenId: "asset" }],
  });
  mocks.auth.mockResolvedValue({
    client: {
      from: (table: string) => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        single: async () => ({ data: mocks.wallet() }),
        then(resolve: (value: unknown) => void) {
          resolve({
            data:
              table === "watchlist"
                ? [
                    {
                      metadata: mocks.market(),
                    },
                  ]
                : [],
          });
        },
      }),
    },
  });
  mocks.admin.mockReturnValue({
    rpc: mocks.snapshot,
    from: (table: string) => ({
      update(value: unknown) {
        mocks.warning(value);
        return this;
      },
      select() {
        return this;
      },
      eq() {
        return this;
      },
      then(resolve: (value: unknown) => void) {
        resolve({
          data: table === "orders" ? mocks.previous() : [],
        });
      },
    }),
  });
  mocks.snapshot.mockResolvedValue({ error: null });
  mocks.positions.mockReturnValue([]);
  mocks.pages.mockReturnValue([[]]);
  mocks.previous.mockReturnValue([
    { id: orderId, payload: { filled: 36.36, averagePrice: 0, active: false } },
  ]);
  mocks.order.mockResolvedValue(venueOrder);
  mocks.trades.mockResolvedValue([
    {
      id: "trade",
      takerOrderId: orderId,
      assetId: "asset",
      side: "BUY",
      price: "0.05",
      size: "36.36",
      status: "CONFIRMED",
      updatedAt: "2026-11-29T23:52:10Z",
      makerOrders: [],
    },
  ]);
});
function request(walletId = "wallet", signer = address) {
  return new Request("https://polydesk.example/api/wallets/sync", {
    method: "POST",
    headers: {
      origin: "https://polydesk.example",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      walletId,
      signer,
      credentials: { key: "test", secret: "test", passphrase: "test" },
    }),
  });
}
it("backfills a completed order's actual 5 cent execution without replacing its 11 cent limit", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.order).toHaveBeenCalledWith({ orderId });
  const snapshot = mocks.snapshot.mock.calls[0][1];
  expect(snapshot.p_orders[0]).toMatchObject({
    price: 0.11,
    averagePrice: expect.closeTo(0.05, 12),
    filled: 36.36,
    status: "Filled",
  });
  expect(snapshot.p_markets).toEqual([]);
});
it("still synchronizes verified balances and statuses when execution details are unavailable", async () => {
  mocks.trades.mockRejectedValue(Error("Upstream unavailable"));
  expect((await POST(request())).status).toBe(200);
  const snapshot = mocks.snapshot.mock.calls[0][1];
  expect(snapshot.p_cash).toBe(3.1);
  expect(snapshot.p_orders[0]).toMatchObject({
    averagePrice: 0,
    filled: 36.36,
    status: "Filled",
  });
});
it("keeps balance synchronization available when a historical filled order can no longer be fetched", async () => {
  mocks.order.mockRejectedValue(Error("Order history unavailable"));
  expect((await POST(request())).status).toBe(200);
  const snapshot = mocks.snapshot.mock.calls[0][1];
  expect(snapshot.p_cash).toBe(3.1);
  expect(snapshot.p_orders).toEqual([]);
});
it("reconciles a formerly open 6.25-share order and its newly visible position from verified venue data", async () => {
  mocks.previous.mockReturnValue([
    { id: orderId, payload: { filled: 0, averagePrice: 0, active: true } },
  ]);
  mocks.positions.mockReturnValue([
    {
      assetId: "asset",
      status: "OPEN",
      currentSize: "6.25",
      avgPrice: "0.8",
      currentPrice: "0.825",
      realizedPnl: "0",
    },
  ]);
  mocks.order.mockResolvedValue({
    ...venueOrder,
    originalSize: "6.25",
    sizeMatched: "6.25",
    price: "0.8",
  });
  mocks.trades.mockResolvedValue([
    {
      id: "trade",
      takerOrderId: orderId,
      assetId: "asset",
      side: "BUY",
      price: "0.8",
      size: "6.25",
      status: "TRADE_STATUS_CONFIRMED",
      updatedAt: "2026-11-30T00:22:00Z",
      makerOrders: [],
    },
  ]);
  expect((await POST(request())).status).toBe(200);
  const snapshot = mocks.snapshot.mock.calls[0][1];
  expect(snapshot.p_positions[0]).toMatchObject({
    quantity: 6.25,
    averageEntry: 0.8,
  });
  expect(snapshot.p_markets[0].outcomes[0].price).toBe(0.825);
  expect(snapshot.p_orders[0]).toMatchObject({
    filled: 6.25,
    remaining: 0,
    status: "Filled",
    averagePrice: 0.8,
  });
});
it("does not discard a real position or balance when the active order belongs to an unavailable signer", async () => {
  mocks.previous.mockReturnValue([
    { id: orderId, payload: { filled: 0, averagePrice: 0, active: true } },
  ]);
  mocks.positions.mockReturnValue([
    {
      assetId: "asset",
      status: "OPEN",
      currentSize: "6.25",
      avgPrice: "0.8",
      currentPrice: "0.825",
      realizedPnl: "0",
    },
  ]);
  mocks.order.mockRejectedValue(
    Error("Another signer's order is not accessible"),
  );
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect((await response.json()).warning).toContain("История заявок");
  const snapshot = mocks.snapshot.mock.calls[0][1];
  expect(snapshot.p_positions[0].quantity).toBe(6.25);
  expect(snapshot.p_orders).toEqual([]);
  expect(mocks.warning).toHaveBeenCalledWith({
    sync_error: expect.stringContaining("История заявок"),
  });
});
it("reads every open-order page instead of rejecting a continuation cursor", async () => {
  mocks.previous.mockReturnValue([]);
  mocks.pages.mockReturnValue([
    [{ ...venueOrder, id: "first", sizeMatched: "0" }],
    [{ ...venueOrder, id: "second", sizeMatched: "0" }],
  ]);
  expect((await POST(request())).status).toBe(200);
  expect(
    mocks.snapshot.mock.calls[0][1].p_orders.map(
      (order: { id: string }) => order.id,
    ),
  ).toEqual(["first", "second"]);
});

it("never attributes another wallet's order to the authenticated account", async () => {
  mocks.order.mockResolvedValue({
    ...venueOrder,
    makerAddress: "0x2222222222222222222222222222222222222222",
  });
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.snapshot.mock.calls[0][1].p_orders).toEqual([]);
  expect((await response.json()).verifiedOrderIds).toEqual([]);
});
it("stores the actual extra shares of a budget market BUY without an impossible overfill", async () => {
  mocks.order.mockResolvedValue({
    ...venueOrder,
    orderType: "FOK",
    price: "0.76",
    originalSize: "3.8947",
    sizeMatched: "3.946664",
  });
  mocks.trades.mockResolvedValue([
    {
      id: "budget-fill",
      takerOrderId: orderId,
      assetId: "asset",
      side: "BUY",
      price: "0.75",
      size: "3.946664",
      status: "CONFIRMED",
      updatedAt: "2026-12-19T01:55:49Z",
      makerOrders: [],
    },
  ]);
  expect((await POST(request())).status).toBe(200);
  expect(mocks.snapshot.mock.calls[0][1].p_orders[0]).toMatchObject({
    type: "Market",
    tif: "FOK",
    originalQuantity: 3.8947,
    quantity: 3.946664,
    filled: 3.946664,
    remaining: 0,
    status: "Filled",
    active: false,
    averagePrice: 0.75,
  });
});
it("does not persist impossible share-based limit overfills", async () => {
  mocks.order.mockResolvedValue({
    ...venueOrder,
    originalSize: "3",
    sizeMatched: "4",
  });
  expect((await POST(request())).status).toBe(200);
  expect(mocks.snapshot.mock.calls[0][1].p_orders).toEqual([]);
});
it("re-reads an older completed budget BUY whose estimated quantity is below its fills", async () => {
  mocks.previous.mockReturnValue([
    {
      id: orderId,
      payload: {
        source: "Polymarket",
        type: "Market",
        tif: "FOK",
        side: "Buy",
        status: "Filled",
        active: false,
        remaining: 0,
        quantity: 3.8947,
        filled: 3.946664,
        averagePrice: 0.75,
      },
    },
  ]);
  mocks.order.mockResolvedValue({
    ...venueOrder,
    orderType: "FOK",
    price: "0.76",
    originalSize: "3.8947",
    sizeMatched: "3.946664",
  });
  expect((await POST(request())).status).toBe(200);
  expect(mocks.order).toHaveBeenCalledWith({ orderId });
  expect(mocks.snapshot.mock.calls[0][1].p_orders[0]).toMatchObject({
    quantity: 3.946664,
    filled: 3.946664,
    originalQuantity: 3.8947,
  });
});
for (const [i, name] of ["Main", "Slavik", "Stas", "Bob"].entries()) {
  for (const side of ["BUY", "SELL"] as const)
    for (const phase of ["LIVE", "PARTIAL", "MATCHED"] as const) {
      it(`reconciles ${name} ${side} limit ${phase} without corrupting quantities or another wallet`, async () => {
        const owner = `0x${String(i + 5).repeat(40)}`;
        const wallet = {
          id: `wallet-${name}`,
          workspace_id: "workspace",
          address: owner,
          signer_address: owner,
        };
        mocks.wallet.mockReturnValue(wallet);
        mocks.market.mockReturnValue({
          id: "market",
          status: "Open",
          outcomes: [{ id: "down", tokenId: "asset" }],
        });
        mocks.previous.mockReturnValue([]);
        const filled = phase === "LIVE" ? "0" : phase === "PARTIAL" ? "2" : "5";
        const o = {
          ...venueOrder,
          makerAddress: owner,
          side,
          orderType: "GTC",
          originalSize: "5",
          sizeMatched: filled,
          status: phase === "PARTIAL" ? "LIVE" : phase,
        };
        mocks.pages.mockReturnValue([[o]]);
        mocks.trades.mockResolvedValue(
          Number(filled) > 0
            ? [
                {
                  id: "trade",
                  takerOrderId: orderId,
                  assetId: "asset",
                  side,
                  price: "0.8",
                  size: filled,
                  status: "CONFIRMED",
                  updatedAt: "2026-12-19T02:00:00Z",
                  makerOrders: [],
                },
              ]
            : [],
        );
        mocks.positions.mockReturnValue([
          {
            assetId: "asset",
            status: "OPEN",
            currentSize: side === "BUY" ? filled : String(5 - Number(filled)),
            avgPrice: "0.7",
            currentPrice: "0.8",
            realizedPnl: "0",
          },
        ]);
        expect((await POST(request(wallet.id, owner))).status).toBe(200);
        const snapshot = mocks.snapshot.mock.calls[0][1],
          result = snapshot.p_orders[0];
        expect(snapshot.p_wallet).toBe(wallet.id);
        expect(result).toMatchObject({
          walletId: wallet.id,
          quantity: 5,
          filled: Number(filled),
          remaining: 5 - Number(filled),
          active: phase !== "MATCHED",
          status:
            phase === "LIVE"
              ? "Open"
              : phase === "PARTIAL"
                ? "Partial"
                : "Filled",
        });
        expect(result.quantity - result.filled - result.remaining).toBe(0);
        expect(
          snapshot.p_positions.every(
            (p: { walletId: string }) => p.walletId === wallet.id,
          ),
        ).toBe(true);
      });
    }
}

it("removes a verified worthless resolved remnant from the snapshot while preserving loss and history", async () => {
  mocks.market.mockReturnValue({
    id: "market",
    status: "Closed",
    outcomes: [{ id: "down", tokenId: "asset", price: 0 }],
  });
  mocks.positions.mockReturnValue([
    {
      assetId: "asset",
      status: "REDEEMABLE",
      currentSize: "36.36",
      currentPrice: "0",
      avgPrice: "0.0499",
      realizedPnl: "-0.0864",
    },
  ]);
  const response = await POST(request());
  expect(response.status).toBe(200);
  const snapshot = mocks.snapshot.mock.calls[0][1];
  expect(snapshot.p_positions).toEqual([]);
  expect(snapshot.p_cash).toBe(3.1);
  expect(snapshot.p_realized).toBeCloseTo(-1.900764, 8);
  expect(snapshot.p_orders[0].status).toBe("Filled");
});
