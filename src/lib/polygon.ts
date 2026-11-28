import "server-only";
import { createPublicClient, http, fallback } from "viem";
import { polygon } from "viem/chains";
export function polygonClient() {
  const custom = process.env.POLYGON_RPC_URL;
  return createPublicClient({
    chain: polygon,
    transport: custom
      ? http(custom, { timeout: 10000, retryCount: 1 })
      : fallback([
          http("https://polygon-bor-rpc.publicnode.com", {
            timeout: 10000,
            retryCount: 1,
          }),
          http("https://polygon-rpc.com", { timeout: 10000, retryCount: 1 }),
        ]),
  });
}
