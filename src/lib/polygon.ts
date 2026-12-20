import "server-only";
import { createPublicClient, fallback, http } from "viem";
import { polygon } from "viem/chains";
export function polygonClient(options: { retryCount?: number } = {}) {
  const custom = process.env.POLYGON_RPC_URL;
  // Read-only RPCs fail over promptly; a stalled provider must not hold every wallet refresh.
  const endpoints = [
    ...new Set([
      ...(custom ? [custom] : []),
      "https://polygon.gateway.tenderly.co",
      "https://polygon.drpc.org",
      "https://polygon-bor-rpc.publicnode.com",
    ]),
  ];
  return createPublicClient({
    chain: polygon,
    transport: fallback(
      endpoints.map((url) => http(url, { timeout: 4000, retryCount: 0 })),
      { retryCount: options.retryCount ?? 1 },
    ),
  });
}
