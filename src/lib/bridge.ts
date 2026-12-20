import { fundingNetwork, fundingNetworks } from "@/domain/bridge";
import { addressLookup } from "@/domain/public-http";
import "server-only";
import { Agent, fetch } from "undici";
import { z } from "zod";
const dispatcher = new Agent({
  connect: { timeout: 5000, lookup: addressLookup(0) },
});
export async function bridgeRequest(
  path: string,
  body?: unknown,
): Promise<unknown> {
  // Fixed origin and caller-owned paths. Never proxy client-supplied URLs or credentials.
  const response = await fetch(`https://bridge.polymarket.com${path}`, {
    dispatcher,
    method: body ? "POST" : "GET",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(18000),
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error(
      response.status === 429
        ? "Мост ограничил запросы. Повторите позже."
        : "Мост Polymarket временно недоступен. Повторите проверку статуса.",
    );
  }
  return response.json();
}
const assets = z.object({
  supportedAssets: z.array(
    z.object({
      chainId: z.union([z.string(), z.number()]),
      token: z.object({
        address: z.string(),
        symbol: z.string(),
        decimals: z.number(),
      }),
      minCheckoutUsd: z.number().nonnegative(),
    }),
  ),
});
export async function listFundingAssets() {
  const supported = assets.parse(await bridgeRequest("/supported-assets"));
  return fundingNetworks.flatMap((network) => {
    const asset = supported.supportedAssets.find(
      (a) =>
        Number(a.chainId) === network.chain.id &&
        a.token.address.toLowerCase() === network.token.toLowerCase() &&
        a.token.decimals === 6 &&
        a.token.symbol === network.symbol,
    );
    return asset
      ? [
          {
            chainId: network.chain.id,
            chainName: network.chain.name,
            token: network.token,
            symbol: network.symbol,
            minCheckoutUsd: asset.minCheckoutUsd,
          },
        ]
      : [];
  });
}
export async function supportedFundingAsset(chainId: number, token?: string) {
  const network = fundingNetwork(chainId, token);
  const asset = (await listFundingAssets()).find(
    (a) =>
      a.chainId === chainId &&
      a.token.toLowerCase() === network.token.toLowerCase(),
  );
  if (!asset)
    throw Error(
      "Мост сейчас не поддерживает USDC в выбранной сети. Выберите другую сеть.",
    );
  return { ...network, min: asset.minCheckoutUsd };
}
