import { beforeEach, afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  admin: vi.fn(),
  grant: vi.fn(),
  apply: vi.fn(),
}));
vi.mock("../src/lib/supabase/server", () => ({
  authenticatedSupabase: mocks.auth,
}));
vi.mock("../src/lib/supabase/admin", () => ({ adminSupabase: mocks.admin }));
vi.mock("../src/lib/trading-authority", () => ({
  savedClobGrant: mocks.grant,
}));
vi.mock("../src/lib/polygon", () => ({
  polygonClient: () => ({ readContract: async () => 1000000n }),
}));
vi.mock("@polymarket/client", async (original) => ({
  ...(await original<typeof import("@polymarket/client")>()),
  createPublicClient: () => ({
    listPositions: async function* () {
      yield { items: [] };
    },
  }),
  createSecureClient: async () => ({
    account: { walletType: 3, signerType: "SESSION_KEY" },
  }),
}));
import { POST } from "../src/app/api/wallets/sync/route";
beforeEach(() => {
  vi.clearAllMocks();
  const wallet = {
    id: "wallet",
    workspace_id: "space",
    address: "0x1111111111111111111111111111111111111111",
    signer_address: "0x2222222222222222222222222222222222222222",
  };
  mocks.auth.mockResolvedValue({
    userId: "user",
    client: {
      from: (table: string) => {
        const q = {
          select: () => q,
          eq: () => q,
          single: async () => ({ data: wallet }),
          maybeSingle: async () => ({
            data: {
              address: wallet.address,
              signer_address: wallet.signer_address,
            },
          }),
          then: (resolve: (v: unknown) => unknown) =>
            Promise.resolve(
              resolve({ data: table === "watchlist" ? [] : null }),
            ),
        };
        return q;
      },
    },
  });
  mocks.admin.mockReturnValue({
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        update: () => q,
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve(resolve({ data: [], error: null })),
      };
      return q;
    },
    rpc: mocks.apply,
  });
  mocks.apply.mockResolvedValue({ error: null });
  mocks.grant.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());
it("keeps public balances/positions syncing when a saved delegate is revoked instead of aborting the whole account refresh", async () => {
  const result = await POST(
    new Request("https://polydesk.example/api/wallets/sync", {
      method: "POST",
      headers: {
        origin: "https://polydesk.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        walletId: "wallet",
        signer: "0x3333333333333333333333333333333333333333",
        credentials: { key: "test", secret: "test", passphrase: "test" },
      }),
    }),
  );
  expect(result.status).toBe(200);
  expect((await result.json()).warning).toContain("Баланс и позиции обновлены");
  expect(mocks.apply).toHaveBeenCalledWith(
    "apply_wallet_snapshot",
    expect.objectContaining({ p_cash: 1, p_positions: [], p_orders: [] }),
  );
});
