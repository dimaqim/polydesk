import type { VenueExecution } from "@/domain/venue-execution";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { createPublicClient } from "@polymarket/client";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  const { data: wallets, error } = await auth.client
    .from("wallets")
    .select("id,name,address")
    .is("archived_at", null)
    .limit(100);
  if (error)
    return Response.json(
      { error: "Не удалось прочитать счета." },
      { status: 503, headers },
    );
  const client = createPublicClient({
    fetch: (url, init) =>
      fetch(url, { ...init, signal: AbortSignal.timeout(12000) }),
  });
  const trades: VenueExecution[] = [];
  const unavailable: string[] = [];
  const unavailableWalletIds: string[] = [];
  const started = Date.now();
  for (let i = 0; i < (wallets?.length ?? 0); i += 2) {
    if (Date.now() - started > 40000) {
      unavailable.push(...(wallets ?? []).slice(i).map((w) => w.name));
      unavailableWalletIds.push(...(wallets ?? []).slice(i).map((w) => w.id));
      break;
    }
    await Promise.all(
      (wallets ?? []).slice(i, i + 2).map(async (wallet) => {
        try {
          const page = await client
            .listTrades({
              user: wallet.address,
              takerOnly: false,
              pageSize: 100,
            })
            .firstPage();
          for (const t of page.items) {
            const quantity = Number(t.size),
              price = Number(t.price);
            if (
              t.wallet.toLowerCase() !== wallet.address.toLowerCase() ||
              !t.transactionHash ||
              !Number.isFinite(quantity) ||
              quantity <= 0 ||
              !Number.isFinite(price) ||
              price < 0 ||
              price > 1 ||
              !Number.isFinite(t.timestamp)
            )
              continue;
            trades.push({
              id: `${wallet.id}:${t.transactionHash}:${t.assetId}:${t.side}:${t.size}:${t.price}`,
              walletId: wallet.id,
              walletName: wallet.name,
              assetId: t.assetId,
              market: t.title ?? "Рынок Polymarket",
              eventSlug: t.eventSlug ?? t.slug ?? "",
              outcome: t.outcome ?? "Доля",
              side: t.side,
              quantity,
              price,
              time: t.timestamp,
              transactionHash: t.transactionHash,
            });
          }
        } catch {
          unavailable.push(wallet.name);
          unavailableWalletIds.push(wallet.id);
        }
      }),
    );
  }
  return Response.json(
    {
      trades: [...new Map(trades.map((t) => [t.id, t])).values()].sort(
        (a, b) => b.time - a.time,
      ),
      unavailable,
      unavailableWalletIds,
    },
    { headers },
  );
}
