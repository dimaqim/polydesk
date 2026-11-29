import { expect, it, vi } from "vitest";
import {
  createSecureClient,
  relayerApiKey,
  production,
  type Signer,
  type ApiKeyCreds,
} from "@polymarket/client";
import { prepareTradingApprovals } from "@polymarket/client/actions";
import { polymarketEnvironment } from "../src/domain/polymarket-environment";
it("routes the official SDK approval batch away from the free RPC 10-call limit without signing or sending", async () => {
  const owner = "0x4c27465418bed74bacfdedbc2e8d992c8d1d3fd7",
    wallet = "0xFE3717B3e9e6805D49C1cE040e27eBAAd5f7c580",
    key = "00000000-0000-4000-8000-000000000001";
  const reject = vi.fn(async () => {
    throw Error("Must not sign or send");
  });
  let calls = 0;
  const client = await createSecureClient({
    environment: polymarketEnvironment,
    wallet,
    signer: {
      getAddress: async () =>
        owner as Awaited<ReturnType<Signer["getAddress"]>>,
      signMessage: reject,
      signTypedData: reject,
      sendTransaction: reject,
    },
    credentials: {
      key: key as ApiKeyCreds["key"],
      secret: Buffer.alloc(32).toString("base64"),
      passphrase: "test",
    },
    apiKey: relayerApiKey({ key: "test", address: owner }),
    fetch: async (input, init) => {
      const request =
        input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);
      if (url.pathname === "/auth/api-keys")
        return Response.json({ apiKeys: [key] });
      if (url.pathname === "/deployed")
        return Response.json({ deployed: true });
      expect(url.href).toBe("https://polygon-bor-rpc.publicnode.com/");
      const batch = await request.json();
      expect(Array.isArray(batch)).toBe(true);
      calls = batch.length;
      expect(calls).toBeGreaterThan(10);
      expect(
        batch.every((r: { method: string }) => r.method === "eth_call"),
      ).toBe(true);
      return Response.json(
        batch.map((r: { id: number; params: [{ data: string }] }) => ({
          jsonrpc: "2.0",
          id: r.id,
          result: r.params[0].data.startsWith("0xe985e9c5")
            ? `0x${"0".repeat(63)}1`
            : `0x${"f".repeat(64)}`,
        })),
      );
    },
  });
  await prepareTradingApprovals(client);
  expect(calls).toBeGreaterThan(10);
  expect(reject).not.toHaveBeenCalled();
  expect(polymarketEnvironment.chainId).toBe(production.chainId);
});
