import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  admin: vi.fn(),
  snapshot: vi.fn(),
  trades: vi.fn(),
  order: vi.fn(),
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
    listPositions: () => ({
      async *[Symbol.asyncIterator]() {
        yield { items: [] };
      },
    }),
  }),
  createSecureClient: async () => ({
    account: { walletType: 3, signerType: "OWNER" },
    listWalletOpenOrders: () => ({ firstPage: async () => ({ items: [] }) }),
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
  mocks.auth.mockResolvedValue({
    client: {
      from: (table: string) => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        single: async () => ({ data: wallet }),
        then(resolve: (value: unknown) => void) {
          resolve({
            data:
              table === "watchlist"
                ? [
                    {
                      metadata: {
                        id: "market",
                        outcomes: [{ id: "down", tokenId: "asset" }],
                      },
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
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      then(resolve: (value: unknown) => void) {
        resolve({
          data: [
            {
              id: orderId,
              payload: { filled: 36.36, averagePrice: 0, active: false },
            },
          ],
        });
      },
    }),
  });
  mocks.snapshot.mockResolvedValue({ error: null });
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
function request() {
  return new Request("https://polydesk.example/api/wallets/sync", {
    method: "POST",
    headers: {
      origin: "https://polydesk.example",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      walletId: "wallet",
      signer: address,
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
