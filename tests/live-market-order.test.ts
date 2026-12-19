import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  book: vi.fn(),
  place: vi.fn(),
  session: vi.fn(),
}));
vi.mock("@polymarket/client", async (load) => ({
  ...(await load<typeof import("@polymarket/client")>()),
  createPublicClient: () => ({ fetchOrderBook: mock.book }),
}));
vi.mock("../src/domain/wallet-sessions", async (load) => ({
  ...(await load<typeof import("../src/domain/wallet-sessions")>()),
  activeTradingSession: mock.session,
}));
import { placeLiveOrders } from "../src/domain/live-wallet";
import { seed } from "./fixtures/workspace";
import type { OrderRequest } from "../src/domain/types";
let state: ReturnType<typeof seed>;
let syncFails = false;
beforeEach(() => {
  vi.clearAllMocks();
  syncFails = false;
  state = seed();
  state.markets[0].source = "polymarket";
  state.markets[0].status = "Open";
  state.markets[0].acceptingOrders = true;
  state.markets[0].outcomes[0].tokenId = "123";
  mock.book.mockResolvedValue({
    tickSize: 0.01,
    minOrderSize: 5,
    asks: [{ price: "0.745", size: "20" }],
    bids: [{ price: "0.735", size: "20" }],
  });
  mock.place.mockResolvedValue({ ok: true, orderId: "accepted" });
  mock.session.mockReturnValue({
    client: {
      placeMarketOrder: mock.place,
      fetchClosedOnlyMode: async () => false,
      credentials: {},
      account: { signer: "signer" },
    },
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      if (input.startsWith("/api/markets"))
        return Response.json({ markets: state.markets });
      if (input.includes("geoblock")) return Response.json({ blocked: false });
      if (input.startsWith("/api/wallets/readiness"))
        return Response.json({
          verified: true,
          deployed: true,
          approved: true,
        });
      if (input === "/api/wallets/sync")
        return Response.json(syncFails ? { error: "Read delayed" } : {}, {
          status: syncFails ? 503 : 200,
        });
      throw Error("Unexpected endpoint");
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());
function request(side: "Buy" | "Sell" = "Buy"): OrderRequest {
  return {
    id: "test",
    marketId: state.markets[0].id,
    outcomeId: state.markets[0].outcomes[0].id,
    side,
    type: "Market",
    tif: "FAK",
    limitPrice: 0,
    maxPrice: side === "Buy" ? 0.99 : 0.01,
    slippage: 2,
    allocations: [{ walletId: state.wallets[0].id, amount: 1 }],
  };
}
it("submits a market buy with current book protection quantized to the venue tick", async () => {
  await placeLiveOrders(state, request());
  expect(mock.place).toHaveBeenCalledWith(
    expect.objectContaining({ maxPrice: "0.75", amount: 1, maxSpend: 1 }),
  );
});
it("uses inward-rounded protection on a sale too", async () => {
  await placeLiveOrders(state, request("Sell"));
  expect(mock.place).toHaveBeenCalledWith(
    expect.objectContaining({ minPrice: "0.73", shares: 1 }),
  );
});
it("retains an accepted receipt when verified status read is delayed", async () => {
  syncFails = true;
  const receipts = await placeLiveOrders(state, request());
  expect(mock.place).toHaveBeenCalledTimes(1);
  expect(receipts).toHaveLength(1);
  expect(receipts[0]).toMatchObject({
    orderId: "accepted",
    error: expect.stringContaining("не отправляйте её повторно"),
  });
});
it("does not submit a market order into an empty book", async () => {
  mock.book.mockResolvedValue({ tickSize: 0.01, asks: [], bids: [] });
  await expect(placeLiveOrders(state, request())).rejects.toThrow(
    "нет встречных заявок",
  );
  expect(mock.place).not.toHaveBeenCalled();
});
