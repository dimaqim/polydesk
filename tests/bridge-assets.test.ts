import { beforeEach, expect, it, vi } from "vitest";
import { fundingNetwork } from "../src/domain/bridge";
const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("undici", () => ({ Agent: class {}, fetch: mocks.fetch }));
import { listFundingAssets, supportedFundingAsset } from "../src/lib/bridge";
const bridged = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174";
beforeEach(() => {
  mocks.fetch.mockReset();
  mocks.fetch.mockImplementation(async () =>
    Response.json({
      supportedAssets: [
        {
          chainId: "137",
          token: {
            address: fundingNetwork(137).token,
            symbol: "USDC",
            decimals: 6,
          },
          minCheckoutUsd: 2,
        },
        {
          chainId: "137",
          token: { address: bridged, symbol: "USDC.e", decimals: 6 },
          minCheckoutUsd: 3,
        },
      ],
    }),
  );
});
it("selects the upstream-confirmed contract and minimum for USDC.e separately from native USDC", async () => {
  const list = await listFundingAssets();
  expect(list).toHaveLength(2);
  expect(await supportedFundingAsset(137, bridged)).toMatchObject({
    token: bridged,
    symbol: "USDC.e",
    min: 3,
  });
  expect(await supportedFundingAsset(137)).toMatchObject({
    token: fundingNetwork(137).token,
    symbol: "USDC",
    min: 2,
  });
});
it("fails closed when the bridge no longer lists the exact USDC.e contract", async () => {
  mocks.fetch.mockResolvedValue(Response.json({ supportedAssets: [] }));
  await expect(supportedFundingAsset(137, bridged)).rejects.toThrow(
    "не поддерживает",
  );
});
