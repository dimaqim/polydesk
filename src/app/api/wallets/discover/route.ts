import { createPublicClient } from "@polymarket/client";
import { z } from "zod";
import { authenticatedSupabase } from "@/lib/supabase/server";
import {
  ownerWallets,
  ownerWalletType,
  walletTypeName,
} from "@/domain/wallet-identity";
import { polygonClient } from "@/lib/polygon";
import type { Address } from "viem";
export const maxDuration = 30;
const headers = { "Cache-Control": "private, no-store" };
/** Public profile + official derivation + deployed bytecode; never create a new account implicitly. */
export async function GET(request: Request) {
  if (!(await authenticatedSupabase()))
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  const owner = z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .safeParse(new URL(request.url).searchParams.get("owner"));
  if (!owner.success)
    return Response.json(
      { error: "Выберите владельца в MetaMask." },
      { status: 422, headers },
    );
  try {
    const profile = await createPublicClient({
      fetch: (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(10000) }),
    }).fetchPublicProfile({ address: owner.data });
    const derived = ownerWallets(owner.data as Address);
    const candidates =
      profile?.wallet &&
      ownerWalletType(owner.data as Address, profile.wallet) !== undefined
        ? derived.filter(
            (d) => d.address.toLowerCase() === profile.wallet!.toLowerCase(),
          )
        : derived;
    const deployed = await Promise.all(
      candidates.map(async (c) => ({
        ...c,
        deployed: Boolean(
          await polygonClient().getCode({ address: c.address }),
        ),
      })),
    );
    const accounts = deployed
      .filter((c) => c.deployed)
      .map((c) => ({ address: c.address, type: walletTypeName(c.type) }));
    return Response.json(
      { owner: owner.data, accounts, profileName: profile?.name ?? null },
      { headers },
    );
  } catch {
    return Response.json(
      {
        error:
          "Не удалось найти счёт в Polymarket. Вставьте торговый адрес из профиля вручную и проверьте владельца.",
      },
      { status: 502, headers },
    );
  }
}
