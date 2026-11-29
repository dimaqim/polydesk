import { beforeEach, expect, it, vi } from "vitest";
import { maxUint256 } from "viem";
import { ownerWallets } from "../src/domain/wallet-identity";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  code: vi.fn(),
  approvals: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/server", () => ({
  authenticatedSupabase: mocks.auth,
}));
vi.mock("../src/lib/polygon", () => ({
  polygonClient: () => ({ getCode: mocks.code }),
}));
vi.mock("@polymarket/client", async (original) => ({
  ...(await original<typeof import("@polymarket/client")>()),
  createPublicClient: () => ({ fetchTradingApprovalsState: mocks.approvals }),
}));
import { GET } from "../src/app/api/wallets/readiness/route";
const signer = "0x1111111111111111111111111111111111111111";
const wallet = {
  id: "wallet",
  workspace_id: "workspace",
  address: ownerWallets(signer)[0].address,
  signer_address: signer,
};
beforeEach(() => {
  vi.clearAllMocks();
  const query = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    single: async () => ({ data: wallet }),
    maybeSingle: async () => ({
      data: { address: wallet.address, signer_address: signer },
      error: null,
    }),
  };
  mocks.auth.mockResolvedValue({
    userId: "user",
    client: { from: () => query },
  });
  mocks.code.mockResolvedValue("0x6000");
  mocks.approvals.mockResolvedValue({
    isFullyApproved: false,
    missing: {
      erc20: [
        { amount: maxUint256, spenderAddress: signer, tokenAddress: signer },
      ],
      erc1155: [],
    },
  });
});
it("serializes missing SDK bigint allowances as exact JSON strings without hiding verified ownership", async () => {
  const r = await GET(
    new Request(
      "https://polydesk.example/api/wallets/readiness?walletId=wallet",
    ),
  );
  expect(r.status).toBe(200);
  const body = await r.json();
  expect(body).toMatchObject({
    deployed: true,
    verified: true,
    approved: false,
    walletTypeName: "Deposit Wallet",
  });
  expect(body.missing.erc20[0].amount).toBe(maxUint256.toString());
});
it("returns approved only when the venue confirms all permissions", async () => {
  mocks.approvals.mockResolvedValue({
    isFullyApproved: true,
    missing: { erc20: [], erc1155: [] },
  });
  const r = await GET(
    new Request(
      "https://polydesk.example/api/wallets/readiness?walletId=wallet",
    ),
  );
  expect(r.status).toBe(200);
  expect((await r.json()).approved).toBe(true);
});
it("does not claim readiness when the upstream check fails or the wallet is not deployed", async () => {
  mocks.approvals.mockRejectedValueOnce(Error("Upstream unavailable"));
  const failed = await GET(
    new Request(
      "https://polydesk.example/api/wallets/readiness?walletId=wallet",
    ),
  );
  expect(failed.status).toBe(502);
  expect((await failed.json()).approved).toBeUndefined();
  mocks.code.mockResolvedValue(undefined);
  mocks.approvals.mockClear();
  const pending = await GET(
    new Request(
      "https://polydesk.example/api/wallets/readiness?walletId=wallet",
    ),
  );
  expect(pending.status).toBe(200);
  expect(await pending.json()).toMatchObject({
    deployed: false,
    approved: false,
    missing: null,
  });
  expect(mocks.approvals).not.toHaveBeenCalled();
});
