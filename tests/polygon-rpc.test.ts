import { afterEach, expect, it, vi } from "vitest";
import { erc20Abi } from "viem";
vi.mock("server-only", () => ({}));
import { polygonClient } from "../src/lib/polygon";
const read = () =>
  polygonClient().readContract({
    address: "0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB",
    abi: erc20Abi,
    functionName: "balanceOf",
    args: ["0x1111111111111111111111111111111111111111"],
  });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("fails over from an unavailable configured RPC and returns the verified balance", async () => {
  vi.stubEnv("POLYGON_RPC_URL", "https://unavailable.invalid");
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push(String(url));
      if (String(url).includes("unavailable.invalid"))
        throw Error("RPC unavailable");
      const body = JSON.parse(String(init.body));
      return Response.json({
        jsonrpc: "2.0",
        id: body.id,
        result: `0x${3940000n.toString(16).padStart(64, "0")}`,
      });
    }),
  );
  expect(await read()).toBe(3940000n);
  expect(new URL(calls[0]).hostname).toBe("unavailable.invalid");
  expect(calls.some((url) => url.includes("tenderly.co"))).toBe(true);
});
it("rejects rather than inventing a zero balance if every RPC is unavailable", async () => {
  vi.stubEnv("POLYGON_RPC_URL", "");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw Error("RPC unavailable");
    }),
  );
  await expect(read()).rejects.toThrow();
});
