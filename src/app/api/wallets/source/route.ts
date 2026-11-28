import { authenticatedSupabase } from "@/lib/supabase/server";
import { polygonClient } from "@/lib/polygon";
import { POLYMARKET_COLLATERAL } from "@/domain/contracts";
import { erc20Abi, formatUnits } from "viem";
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
    const balance = await polygonClient().readContract({
      address: POLYMARKET_COLLATERAL,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [address as `0x${string}`],
    });
    return Response.json(
      { address, balance: Number(formatUnits(balance, 6)) },
      { headers },
    );
  } catch {
    return Response.json(
      { error: "Не удалось получить баланс Polygon. Повторите попытку." },
      { status: 502, headers },
    );
  }
}
