import { forkEnvironmentConfig } from "@polymarket/client";

// The SDK default free RPC rejects approval batches above 10 calls with HTTP 400.
// Keep all production contracts/services and override only the public Polygon RPC.
export const polymarketEnvironment = forkEnvironmentConfig({
  name: "polydesk-production",
  rpc: "https://polygon-bor-rpc.publicnode.com",
});
