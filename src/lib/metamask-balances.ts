import { fundingNetworks } from "@/domain/bridge";
import "server-only";
import { createPublicClient, erc20Abi, formatUnits, http } from "viem";
import { polygonClient } from "./polygon";
export type OwnerBalance = {
  walletId: string;
  address: string;
  balances: {
    chainId: number;
    network: string;
    symbol: string;
    amount: number | null;
  }[];
};
export async function readOwnerBalances(
  wallets: { id: string; signer_address: string }[],
): Promise<OwnerBalance[]> {
  const owners = wallets.filter((w) =>
    /^0x[0-9a-fA-F]{40}$/.test(w.signer_address),
  );
  const results: OwnerBalance[] = owners.map((w) => ({
    walletId: w.id,
    address: w.signer_address,
    balances: [],
  }));
  await Promise.all(
    [...new Set(fundingNetworks.map((n) => n.chain.id))].map(
      async (chainId) => {
        const networks = fundingNetworks.filter((n) => n.chain.id === chainId),
          chain = networks[0].chain;
        const client =
          chainId === 137
            ? polygonClient({ retryCount: 0 })
            : createPublicClient({
                chain,
                transport: http(undefined, { timeout: 8000, retryCount: 0 }),
              });
        const contracts = owners.flatMap((w) =>
          networks.map((n) => ({
            address: n.token,
            abi: erc20Abi,
            functionName: "balanceOf" as const,
            args: [w.signer_address as `0x${string}`],
          })),
        );
        if (!contracts.length) return;
        let values: { status: string; result?: unknown }[] = [];
        try {
          values = await client.multicall({ contracts, allowFailure: true });
        } catch {
          /* Unknown balances stay unknown, never zero. */
        }
        owners.forEach((_, i) =>
          networks.forEach((n, j) => {
            const v = values[i * networks.length + j];
            results[i].balances.push({
              chainId,
              network: chain.name,
              symbol: n.symbol,
              amount:
                v?.status === "success" && typeof v.result === "bigint"
                  ? Number(formatUnits(v.result, 6))
                  : null,
            });
          }),
        );
      },
    ),
  );
  return results;
}
