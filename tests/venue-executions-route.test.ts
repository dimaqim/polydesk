import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  auth: vi.fn(),
  trades: vi.fn(),
  archive: vi.fn(),
  stats: vi.fn(),
}));
vi.mock("../src/lib/supabase/server", () => ({
  authenticatedSupabase: m.auth,
}));
vi.mock("../src/lib/supabase/admin", () => ({
  adminSupabase: () => ({ rpc: m.archive }),
}));
vi.mock("@polymarket/client", () => ({
  createPublicClient: () => ({ listTrades: m.trades }),
  TradeFilterType: { Tokens: "TOKENS" },
}));
import { GET, POST } from "../src/app/api/wallets/executions/route";

const url = "https://polydesk.test/api/wallets/executions";
const post = (origin = "https://polydesk.test") =>
  POST(new Request(url, { method: "POST", headers: { origin } }));
const address = "0x1111111111111111111111111111111111111111";
const trade = {
  wallet: address,
  transactionHash: "0x" + "a".repeat(64),
  assetId: "asset",
  side: "SELL",
  size: "2",
  price: "0.63",
  timestamp: 1700000000000,
  title: "Counter-Strike: Alpha vs Beta (BO3)",
  eventSlug: "cs2-alpha-beta",
  outcome: "Beta",
};
const page = (items = [trade]) => ({
  from: () => ({ firstPage: async () => ({ items, hasMore: false }) }),
});
beforeEach(() => {
  m.auth.mockResolvedValue({
    client: {
      rpc: (fn: string, args: unknown) =>
        fn === "execution_sync_accounts"
          ? {
              limit: async () => ({
                data: [
                  {
                    id: "wallet",
                    name: "1",
                    address,
                    workspace_id: "workspace",
                  },
                ],
              }),
            }
          : m.stats(args),
      from: (name: string) => ({
        select: () =>
          name === "wallets"
            ? { is: async () => ({ data: [{ id: "wallet" }] }) }
            : name === "venue_history_progress"
              ? Promise.resolve({
                  data: [{ wallet_id: "wallet", state: "complete" }],
                })
              : {
                  order: () => ({
                    order: () => ({
                      limit: async () => ({
                        data: [
                          {
                            id: "trade",
                            wallet_id: "wallet",
                            wallets: { name: "1" },
                            market: trade.title,
                            outcome: trade.outcome,
                            event_slug: trade.eventSlug,
                            side: trade.side,
                            quantity: 2,
                            price: 0.63,
                            executed_at: "2023-11-14T22:13:20Z",
                          },
                        ],
                      }),
                    }),
                  }),
                },
      }),
    },
  });
  m.trades.mockReturnValue(page());
  m.archive.mockResolvedValue({ data: 1 });
});
afterEach(() => vi.resetAllMocks());

it("checks origin and authentication before reading or archiving venue data", async () => {
  expect((await post("https://another.test")).status).toBe(403);
  m.auth.mockResolvedValue(null);
  expect((await post()).status).toBe(401);
  expect((await GET(new Request(url))).status).toBe(401);
  expect(m.trades).not.toHaveBeenCalled();
  expect(m.archive).not.toHaveBeenCalled();
});

it("archives a verified external sale and excludes any other account's data", async () => {
  m.trades.mockReturnValue(page([trade, { ...trade, wallet: "0xother" }]));
  expect(await (await post()).json()).toEqual({
    changed: true,
    unavailable: [],
  });
  expect(m.archive).toHaveBeenCalledWith("archive_venue_history", {
    p_workspace: "workspace",
    p_executions: [
      expect.objectContaining({
        wallet_id: "wallet",
        sport: "cs2",
        side: "SELL",
        quantity: 2,
        price: 0.63,
        id: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    ],
    p_progress: [
      expect.objectContaining({ wallet_id: "wallet", state: "complete" }),
    ],
  });
});
it("reports unsuccessful venue reads without recording an empty history checkpoint", async () => {
  m.trades.mockReturnValue({
    from: () => ({
      firstPage: async () => {
        throw Error("timeout");
      },
    }),
  });
  expect(await (await post()).json()).toEqual({
    changed: false,
    unavailable: ["1"],
  });
  expect(m.archive).not.toHaveBeenCalled();
});
it("reads stored fills with the wallet's current name without polling or writing", async () => {
  const result = await (await GET(new Request(url))).json();
  expect(result.trades).toEqual([
    expect.objectContaining({
      walletName: "1",
      side: "SELL",
      quantity: 2,
      price: 0.63,
    }),
  ]);
  expect(m.trades).not.toHaveBeenCalled();
  expect(m.archive).not.toHaveBeenCalled();
});
it("applies statistics scope and rejects dates that would truncate the aggregation", async () => {
  m.stats.mockResolvedValue({ data: [] });
  const valid = await GET(
    new Request(
      url +
        "?from=2026-01-01&to=2026-01-03&bucket=day&wallet=wallet&sport=cs2&side=BUY",
    ),
  );
  expect(await valid.json()).toEqual({
    rows: [],
    importing: false,
    limited: false,
  });
  expect(m.stats).toHaveBeenCalledWith({
    p_from: "2026-01-01",
    p_to: "2026-01-03",
    p_bucket: "day",
    p_wallet: "wallet",
    p_sport: "cs2",
    p_side: "BUY",
  });
  const invalid = await GET(
    new Request(url + "?from=2026-01-01&to=2026-06-01&bucket=hour"),
  );
  expect(invalid.status).toBe(400);
});
