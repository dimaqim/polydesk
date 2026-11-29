import { authenticatedSupabase } from "@/lib/supabase/server";
import { fundingNetwork } from "@/domain/bridge";
import { createPublicClient, http, erc20Abi, formatUnits } from "viem";
import { polygonClient } from "@/lib/polygon";
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!(await authenticatedSupabase()))
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  const address = new URL(request.url).searchParams.get("address");
  if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address))
    return Response.json(
      { error: "Некорректный адрес." },
      { status: 400, headers },
    );
  try {
    const network = fundingNetwork(
      Number(new URL(request.url).searchParams.get("chainId") ?? 137),
      new URL(request.url).searchParams.get("token") ?? undefined,
    );
    const client =
      network.chain.id === 137
        ? polygonClient()
        : createPublicClient({
            chain: network.chain,
            transport: http(undefined, { timeout: 10000, retryCount: 1 }),
          });
    const [balance, nativeBalance] = await Promise.all([
      client.readContract({
        address: network.token,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [address as `0x${string}`],
      }),
      client.getBalance({ address: address as `0x${string}` }),
    ]);
    return Response.json(
      {
        address,
        balance: Number(formatUnits(balance, 6)),
        nativeBalance: formatUnits(nativeBalance, 18),
        nativeSymbol: network.chain.nativeCurrency.symbol,
        chainId: network.chain.id,
        token: network.token,
        symbol: network.symbol,
      },
      { headers },
    );
  } catch {
    return Response.json(
      {
        error: "Не удалось получить баланс выбранной сети. Повторите попытку.",
      },
      { status: 502, headers },
    );
  }
}
