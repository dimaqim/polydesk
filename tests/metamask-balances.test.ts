import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("viem", async (load) => ({
  ...(await load<typeof import("viem")>()),
  createPublicClient: () => ({ multicall: mocks.read }),
}));
vi.mock("../src/lib/polygon", () => ({
  polygonClient: () => ({ multicall: mocks.read }),
}));
import { readOwnerBalances } from "../src/lib/metamask-balances";
beforeEach(() => vi.clearAllMocks());
it("reads the four owners with one batch per chain and never substitutes their Polymarket wallets", async () => {
  const wallets = ["Main", "Slavik", "Stas", "Bob"].map((id, i) => ({
    id,
    signer_address: `0x${String(i + 1).padStart(40, "0")}`,
  }));
  mocks.read.mockImplementation(async ({ contracts }) =>
    contracts.map((c: { args: string[] }) => ({
      status: "success",
      result: BigInt(c.args[0]) * 1000000n,
    })),
  );
  const results = await readOwnerBalances(wallets);
  expect(mocks.read).toHaveBeenCalledTimes(4);
  for (let i = 0; i < 4; i++) {
    expect(results[i].walletId).toBe(wallets[i].id);
    expect(results[i].address).toBe(wallets[i].signer_address);
    expect(results[i].balances).toHaveLength(5);
    expect(results[i].balances.every((b) => b.amount === i + 1)).toBe(true);
  }
});
it("keeps failed network reads unknown and does not call them zero", async () => {
  mocks.read.mockRejectedValue(Error("RPC offline"));
  const results = await readOwnerBalances([
    { id: "Main", signer_address: `0x${"1".repeat(40)}` },
  ]);
  expect(results[0].balances.every((b) => b.amount === null)).toBe(true);
});
it("does not invent a MetaMask balance for a watch-only account without an owner", async () => {
  expect(
    await readOwnerBalances([{ id: "watch", signer_address: "" }]),
  ).toEqual([]);
  expect(mocks.read).not.toHaveBeenCalled();
});
