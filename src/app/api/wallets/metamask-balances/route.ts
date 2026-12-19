import { authenticatedSupabase } from "@/lib/supabase/server";
import { readOwnerBalances, type OwnerBalance } from "@/lib/metamask-balances";
export const maxDuration = 30;
const cache = new Map<
  string,
  { key: string; time: number; data: OwnerBalance[] }
>();
const inFlight = new Map<string, Promise<OwnerBalance[]>>();
export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  const { data: wallets, error } = await auth.client
    .from("wallets")
    .select("id,signer_address")
    .is("archived_at", null);
  if (error)
    return Response.json(
      { error: "Не удалось прочитать кошельки." },
      { status: 503, headers },
    );
  const key = JSON.stringify(
    (wallets ?? []).map((w) => [w.id, w.signer_address]).sort(),
  );
  let saved = cache.get(auth.userId);
  if (!saved || saved.key !== key || Date.now() - saved.time > 30000) {
    const jobKey = auth.userId + key;
    let job = inFlight.get(jobKey);
    if (!job) {
      job = readOwnerBalances(wallets ?? []).finally(() =>
        inFlight.delete(jobKey),
      );
      inFlight.set(jobKey, job);
    }
    try {
      saved = { key, time: Date.now(), data: await job };
      cache.set(auth.userId, saved);
      if (cache.size > 100) cache.delete(cache.keys().next().value!);
    } catch {
      return Response.json(
        { error: "Не удалось прочитать балансы сетей." },
        { status: 502, headers },
      );
    }
  }
  return Response.json(
    { wallets: saved.data, updatedAt: saved.time },
    { headers },
  );
}
