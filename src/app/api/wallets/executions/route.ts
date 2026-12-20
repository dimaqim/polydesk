import { executionSport } from "@/domain/execution-sport";
import type { VenueExecution } from "@/domain/venue-execution";
import { sameOrigin } from "@/lib/request-origin";
import { adminSupabase } from "@/lib/supabase/admin";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { createPublicClient, TradeFilterType } from "@polymarket/client";
import { createHash } from "node:crypto";
import { z } from "zod";

export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) =>
  Response.json({ error }, { status, headers });
const date = z.iso.date();
const statisticsParams = z.object({
  from: date,
  to: date,
  bucket: z.enum(["hour", "day", "week", "month"]),
  wallet: z.string().max(100).nullable(),
  sport: z.enum(["cs2", "dota", "other"]).nullable(),
  side: z.enum(["BUY", "SELL"]).nullable(),
});

export async function GET(request: Request) {
  const auth = await authenticatedSupabase();
  if (!auth) return fail(401, "Войдите в аккаунт.");
  const params = new URL(request.url).searchParams;
  if (params.has("from")) {
    const filter = statisticsParams.safeParse({
      from: params.get("from"),
      to: params.get("to"),
      bucket: params.get("bucket"),
      wallet: params.get("wallet"),
      sport: params.get("sport"),
      side: params.get("side"),
    });
    if (!filter.success || filter.data.from > filter.data.to)
      return fail(400, "Проверьте период статистики.");
    const f = filter.data;
    const days = (Date.parse(f.to) - Date.parse(f.from)) / 86400000 + 1;
    if (
      (f.bucket === "hour" && days > 2) ||
      (f.bucket === "day" && days > 90) ||
      (f.bucket === "week" && days > 365) ||
      days > 3652
    )
      return fail(400, "Выберите подходящий интервал группировки.");
    const [result, wallets, progress] = await Promise.all([
      auth.client.rpc("execution_statistics", {
        p_from: f.from,
        p_to: f.to,
        p_bucket: f.bucket,
        p_wallet: f.wallet,
        p_sport: f.sport,
        p_side: f.side,
      }),
      auth.client.from("wallets").select("id").is("archived_at", null),
      auth.client.from("venue_history_progress").select("wallet_id,state"),
    ]);
    if (result.error || wallets.error || progress.error)
      return fail(503, "Не удалось загрузить статистику.");
    const coverage = new Map(progress.data.map((p) => [p.wallet_id, p.state]));
    const relevant = wallets.data.filter((w) => !f.wallet || w.id === f.wallet);
    return Response.json(
      {
        rows: result.data,
        importing: relevant.some(
          (w) => !coverage.get(w.id) || coverage.get(w.id) === "loading",
        ),
        limited: (f.wallet
          ? progress.data.filter((p) => p.wallet_id === f.wallet)
          : progress.data
        ).some((p) => p.state === "limited"),
      },
      { headers },
    );
  }
  const event = params.get("event");
  let query = auth.client
    .from("venue_executions")
    .select(
      "id,wallet_id,market,outcome,event_slug,side,quantity,price,executed_at,wallets(name)",
    )
    .order("executed_at", { ascending: false })
    .order("id")
    .limit(50);
  if (event) query = query.eq("event_slug", event);
  const { data, error } = await query;
  if (error) return fail(503, "Не удалось прочитать историю исполнений.");
  const trades: VenueExecution[] = data.map((row) => ({
    id: `${row.wallet_id}:${row.id}`,
    walletId: row.wallet_id,
    walletName:
      (row.wallets as unknown as { name: string } | null)?.name ?? "Кошелёк",
    market: row.market,
    eventSlug: row.event_slug,
    outcome: row.outcome,
    side: row.side,
    quantity: Number(row.quantity),
    price: Number(row.price),
    time: Date.parse(row.executed_at),
  }));
  return Response.json({ trades }, { headers });
}

type VenueTrade = Awaited<
  ReturnType<
    ReturnType<ReturnType<typeof createPublicClient>["listTrades"]>["firstPage"]
  >
>["items"][number];

function verifiedRows(
  items: VenueTrade[],
  wallet: { id: string; address: string },
) {
  const seen = new Map<string, number>();
  return items.flatMap((t) => {
    const quantity = Number(t.size),
      price = Number(t.price);
    if (
      t.wallet.toLowerCase() !== wallet.address.toLowerCase() ||
      !/^0x[\da-f]{64}$/i.test(t.transactionHash) ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(price) ||
      price < 0 ||
      price > 1 ||
      !Number.isFinite(t.timestamp) ||
      t.timestamp <= 0 ||
      t.timestamp > Date.now() + 300000 ||
      (t.side !== "BUY" && t.side !== "SELL")
    )
      return [];
    const event_slug = t.eventSlug ?? t.slug ?? "";
    const market = t.title ?? "Рынок Polymarket";
    const key = [
      t.transactionHash.toLowerCase(),
      t.assetId,
      t.side,
      quantity,
      price,
      t.timestamp,
    ].join(":");
    const occurrence = (seen.get(key) ?? 0) + 1;
    seen.set(key, occurrence);
    return [
      {
        id: createHash("sha256").update(`${key}:${occurrence}`).digest("hex"),
        wallet_id: wallet.id,
        transaction_hash: t.transactionHash.toLowerCase(),
        asset_id: t.assetId,
        event_slug,
        sport: executionSport(event_slug, market),
        market,
        outcome: t.outcome ?? "Доля",
        side: t.side,
        quantity,
        price,
        executed_at: new Date(t.timestamp).toISOString(),
      },
    ];
  });
}

type SyncAccount = {
  id: string;
  name: string;
  address: string;
  workspace_id: string;
  latest: string | null;
  anchor: string | null;
  cursor: string | null;
  state: "loading" | "complete" | "limited" | null;
};

export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail(403, "Недопустимый источник запроса.");
  const auth = await authenticatedSupabase();
  if (!auth) return fail(401, "Войдите в аккаунт.");
  const { data, error: walletError } = await auth.client
    .rpc("execution_sync_accounts")
    .limit(100);
  if (walletError || !Array.isArray(data))
    return fail(503, "Не удалось прочитать счета.");
  const wallets = data as SyncAccount[];
  const workspace = wallets[0]?.workspace_id;
  if (!workspace)
    return Response.json({ changed: false, unavailable: [] }, { headers });
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(42000)]);
  const venue = createPublicClient({
    fetch: (url, init) =>
      fetch(url, {
        ...init,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5500)]),
      }),
  });
  const updates = [];
  const executions: ReturnType<typeof verifiedRows> = [];
  const unavailable: string[] = [];
  const started = Date.now();
  for (let i = 0; i < wallets.length; i += 4) {
    if (Date.now() - started > 38000 || request.signal.aborted) {
      unavailable.push(...wallets.slice(i).map((w) => w.name));
      break;
    }
    const batch = await Promise.all(
      wallets.slice(i, i + 4).map(async (wallet) => {
        const options = {
          user: wallet.address,
          takerOnly: false,
          filterType: TradeFilterType.Tokens,
          filterAmount: 0,
          pageSize: 500,
        };
        const anchor = wallet.anchor ?? new Date().toISOString();
        const backfill = !wallet.state || wallet.state === "loading";
        const previous = wallet.cursor ?? null;
        const historic = backfill
          ? venue
              .listTrades({
                ...options,
                window: { end: new Date(anchor) },
                // The SDK's .from(undefined) paginator skips the first page.
                ...(previous
                  ? {
                      cursor: previous as Parameters<
                        ReturnType<typeof venue.listTrades>["from"]
                      >[0],
                    }
                  : {}),
              })
              .firstPage()
          : null;
        async function recentTrades() {
          if (!wallet.anchor) return [];
          const start = Math.max(
            Date.parse(anchor),
            Date.parse(wallet.latest ?? anchor) - 60000,
          );
          const items: VenueTrade[] = [];
          for await (const page of venue.listTrades({
            ...options,
            window: { start: new Date(start) },
          })) {
            items.push(...page.items);
            if (page.limitReached || (page.hasMore && items.length >= 3000))
              throw Error("Recent history exceeded venue depth");
          }
          return items;
        }
        const [fresh, page] = await Promise.allSettled([
          recentTrades(),
          historic,
        ]);
        const rows = [
          ...verifiedRows(
            fresh.status === "fulfilled" ? fresh.value : [],
            wallet,
          ),
          ...verifiedRows(
            page.status === "fulfilled" ? (page.value?.items ?? []) : [],
            wallet,
          ),
        ];
        const oldPage = page.status === "fulfilled" ? page.value : null;
        const cursor = oldPage?.nextCursor ?? null;
        return {
          rows,
          failed: fresh.status === "rejected" || page.status === "rejected",
          update: oldPage
            ? {
                wallet_id: wallet.id,
                anchor,
                previous_cursor: previous,
                cursor,
                state:
                  oldPage.limitReached ||
                  (oldPage.hasMore && (!cursor || cursor === previous))
                    ? "limited"
                    : oldPage.hasMore
                      ? "loading"
                      : "complete",
              }
            : null,
        };
      }),
    );
    for (const [index, result] of batch.entries()) {
      executions.push(...result.rows);
      if (result.update) updates.push(result.update);
      if (result.failed) unavailable.push(wallets[i + index].name);
    }
  }
  const unique = [
    ...new Map(
      executions.map((row) => [`${row.wallet_id}:${row.id}`, row]),
    ).values(),
  ];
  let inserted = 0;
  if (unique.length || updates.length) {
    const admin = adminSupabase();
    unique.sort((a, b) => a.executed_at.localeCompare(b.executed_at));
    const batchSize = 1000;
    for (
      let start = 0;
      start < Math.max(1, unique.length);
      start += batchSize
    ) {
      const end = start + batchSize;
      const { data, error } = await admin.rpc("archive_venue_history", {
        p_workspace: workspace,
        p_executions: unique.slice(start, end),
        p_progress: end >= unique.length ? updates : [],
      });
      if (error)
        return fail(
          503,
          "История пока не сохранена. PolyDesk повторит синхронизацию.",
        );
      inserted += Number(data);
    }
  }
  return Response.json(
    { changed: inserted > 0 || updates.length > 0, unavailable },
    { headers },
  );
}
