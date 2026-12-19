import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  read: vi.fn(),
  select: vi.fn(),
  filter: vi.fn(),
}));
vi.mock("../src/lib/supabase/server", () => ({
  authenticatedSupabase: mocks.auth,
}));
vi.mock("../src/lib/metamask-balances", () => ({
  readOwnerBalances: mocks.read,
}));
import { GET } from "../src/app/api/wallets/metamask-balances/route";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.select.mockReturnValue({ is: mocks.filter });
  mocks.read.mockImplementation(async (wallets) =>
    wallets.map((w: { id: string; signer_address: string }) => ({
      walletId: w.id,
      address: w.signer_address,
      balances: [],
    })),
  );
});
it("requires sign-in before reading any wallet owners", async () => {
  mocks.auth.mockResolvedValue(null);
  expect((await GET()).status).toBe(401);
  expect(mocks.read).not.toHaveBeenCalled();
});
it("uses RLS-filtered active owner addresses and keeps its cache scoped to the signed-in user", async () => {
  for (const user of ["user-first", "user-second"]) {
    const owners = [
      {
        id: user,
        signer_address: `0x${(user === "user-first" ? "1" : "2").repeat(40)}`,
      },
    ];
    mocks.auth.mockResolvedValue({
      userId: user,
      client: { from: () => ({ select: mocks.select }) },
    });
    mocks.filter.mockResolvedValue({ data: owners });
    const r = await GET();
    expect(r.status).toBe(200);
    expect((await r.json()).wallets[0].walletId).toBe(user);
  }
  expect(mocks.filter).toHaveBeenCalledWith("archived_at", null);
  expect(mocks.read).toHaveBeenCalledTimes(2);
});
