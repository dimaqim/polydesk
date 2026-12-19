import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ auth: vi.fn(), trades: vi.fn() }));
vi.mock("../src/lib/supabase/server", () => ({
  authenticatedSupabase: m.auth,
}));
vi.mock("@polymarket/client", () => ({
  createPublicClient: () => ({ listTrades: m.trades }),
}));
import { GET } from "../src/app/api/wallets/executions/route";
const address = "0x1111111111111111111111111111111111111111";
beforeEach(() => {
  m.auth.mockResolvedValue({
    client: {
      from: () => ({
        select: () => ({
          is: () => ({
            limit: async () => ({
              data: [{ id: "wallet", name: "Main", address }],
            }),
          }),
        }),
      }),
    },
  });
  m.trades.mockReturnValue({
    firstPage: async () => ({
      items: [
        {
          wallet: address,
          transactionHash: "0xtransaction",
          assetId: "asset",
          side: "SELL",
          size: "2",
          price: "0.63",
          timestamp: 1700000000000,
          title: "Матч",
          eventSlug: "event",
          outcome: "Команда A",
        },
      ],
    }),
  });
});
afterEach(() => vi.clearAllMocks());
it("requires a verified session", async () => {
  m.auth.mockResolvedValue(null);
  expect((await GET()).status).toBe(401);
  expect(m.trades).not.toHaveBeenCalled();
});
it("reads external sales across trading keys without manufacturing an order or mutating finances", async () => {
  const r = await GET();
  const body = await r.json();
  expect(body.trades).toEqual([
    expect.objectContaining({
      walletId: "wallet",
      side: "SELL",
      quantity: 2,
      price: 0.63,
    }),
  ]);
  expect(body.unavailable).toEqual([]);
  expect(m.trades).toHaveBeenCalledWith({
    user: address,
    takerOnly: false,
    pageSize: 100,
  });
});
it("does not accept a trade attributed to a different wallet", async () => {
  m.trades.mockReturnValue({
    firstPage: async () => ({
      items: [
        {
          wallet: "0xother",
          side: "SELL",
          size: "2",
          price: ".5",
          transactionHash: "hash",
          timestamp: 1,
        },
      ],
    }),
  });
  expect((await (await GET()).json()).trades).toEqual([]);
});
it("reports unavailable history explicitly rather than claiming that no trades exist", async () => {
  m.trades.mockReturnValue({
    firstPage: async () => {
      throw Error("upstream");
    },
  });
  expect((await (await GET()).json()).unavailable).toEqual(["Main"]);
});
