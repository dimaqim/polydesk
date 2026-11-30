import { sameOrigin } from "@/lib/request-origin";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { polygonClient } from "@/lib/polygon";
import { POLYMARKET_COLLATERAL } from "@/domain/contracts";
import { loadPublicEvent } from "@/domain/public-market";
import {
  createPublicClient,
  type OpenOrder,
  type WalletOpenOrder,
  type ClobTrade,
  createSecureClient,
  type Signer,
  type ApiKeyCreds,
  type Position as VenuePosition,
  PositionStatus,
} from "@polymarket/client";
import { erc20Abi, formatUnits } from "viem";
import { z } from "zod";
import type { Market, Order, Position } from "@/domain/types";
import { verifiedOrderAverage } from "@/domain/order-execution";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const input = z.object({
  walletId: z.string().min(1).max(100),
  orderIds: z.array(z.string().min(1).max(200)).max(100).default([]),
  operationId: z.string().uuid().optional(),
  signer: z
    .string()
    .regex(/^0x[0-9a-fA-F]{40}$/)
    .optional(),
  credentials: z
    .object({
      key: z.string().min(1).max(200),
      secret: z.string().min(1).max(500),
      passphrase: z.string().min(1).max(500),
    })
    .optional(),
});
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json(
      { error: "Недопустимый источник." },
      { status: 403, headers },
    );
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  let walletId: string | undefined;
  try {
    const body = input.parse(await request.json());
    walletId = body.walletId;
    const own = await auth.client
      .from("wallets")
      .select("*")
      .eq("id", body.walletId)
      .single();
    if (own.error || !own.data || own.data.archived_at)
      return Response.json(
        { error: "Кошелёк не найден." },
        { status: 404, headers },
      );
    const wallet = own.data;
    const publicClient = createPublicClient({
      fetch: (url, init) =>
        fetch(url, { ...init, signal: AbortSignal.timeout(20000) }),
    });
    async function readPositions(status: PositionStatus) {
      const items: VenuePosition[] = [];
      for await (const page of publicClient.listPositions({
        user: wallet.address,
        status,
        pageSize: 1000,
      })) {
        items.push(...page.items);
        if (items.length > 10000)
          throw Error("Слишком много позиций для одной синхронизации.");
      }
      return items;
    }
    const [openPositions, closedPositions, balance] = await Promise.all([
      readPositions(PositionStatus.Open),
      readPositions(PositionStatus.Closed),
      polygonClient().readContract({
        address: POLYMARKET_COLLATERAL,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [wallet.address as `0x${string}`],
      }),
    ]);
    const positionsPage = {
      items: [
        ...new Map(
          [...closedPositions, ...openPositions].map((p) => [p.assetId, p]),
        ).values(),
      ],
    };
    const admin = adminSupabase();
    const { data: existing } = await auth.client
      .from("watchlist")
      .select("metadata");
    const markets = (existing ?? []).map((row) => row.metadata as Market);
    const needed = [
      ...new Set(
        positionsPage.items
          .map((p) => p.eventSlug ?? p.slug)
          .filter((v): v is string => !!v),
      ),
    ];
    for (const slug of needed) {
      if (markets.some((m) => m.eventSlug === slug || m.slug === slug))
        continue;
      const result = await loadPublicEvent(
        `https://polymarket.com/event/${slug}`,
      );
      for (const market of result.markets)
        if (!markets.some((m) => m.id === market.id)) markets.push(market);
    }
    const positions: Position[] = [];
    for (const position of positionsPage.items) {
      const market = markets.find((m) =>
        m.outcomes.some((o) => o.tokenId === position.assetId),
      );
      const outcome = market?.outcomes.find(
        (o) => o.tokenId === position.assetId,
      );
      if (!market || !outcome)
        throw Error("Не удалось сопоставить позицию с рынком Polymarket.");
      outcome.price = Number(position.currentPrice);
      positions.push({
        id: `${wallet.id}:${position.assetId}`,
        walletId: wallet.id,
        marketId: market.id,
        outcomeId: outcome.id,
        quantity: Number(position.currentSize),
        averageEntry: Number(position.avgPrice),
        realized: Number(position.realizedPnl),
        status: position.status === "CLOSED" ? "Closed" : "Open",
        fills: [],
      });
    }
    const orders: Order[] = [];
    if (body.credentials && body.signer) {
      const refuse = async () => {
        throw Error("Сервер не подписывает операции кошелька.");
      };
      const signer: Signer = {
        getAddress: async () =>
          body.signer as Awaited<ReturnType<Signer["getAddress"]>>,
        signTypedData: refuse,
        signMessage: refuse,
        sendTransaction: refuse,
      };
      const secure = await createSecureClient({
        wallet: wallet.address,
        signer,
        credentials: body.credentials as ApiKeyCreds,
      });
      if (
        body.signer.toLowerCase() !==
        String(wallet.signer_address).toLowerCase()
      ) {
        const { data: proof } = await auth.client
          .from("wallet_connections")
          .select("signer_address,address")
          .eq("workspace_id", wallet.workspace_id)
          .eq("wallet_id", wallet.id)
          .maybeSingle();
        const sessions = await secure.fetchSessionKeys();
        if (
          !proof ||
          proof.address.toLowerCase() !== wallet.address.toLowerCase() ||
          proof.signer_address.toLowerCase() !==
            String(wallet.signer_address).toLowerCase() ||
          !sessions.some(
            (s) =>
              s.address.toLowerCase() === body.signer!.toLowerCase() &&
              s.validUntil * 1000 > Date.now() &&
              (s.scopes.includes("CLOB") || s.scopes.includes("ALL")),
          )
        )
          return Response.json(
            { error: "Торговая сессия не разрешена владельцем." },
            { status: 403, headers },
          );
      }
      const open: {
        items: (OpenOrder | WalletOpenOrder)[];
        nextCursor?: string;
      } = await (
        secure.account.walletType === 3 && secure.account.signerType === "OWNER"
          ? secure.listWalletOpenOrders({})
          : secure.listOpenOrders({})
      ).firstPage();
      if (open.nextCursor)
        throw Error("Требуется постраничная синхронизация заявок.");
      const previous = await admin
        .from("orders")
        .select("id,payload")
        .eq("workspace_id", wallet.workspace_id)
        .eq("wallet_id", wallet.id);
      if (previous.error) throw previous.error;
      const ordersToRead = new Set([
        ...body.orderIds,
        ...(previous.data ?? [])
          .filter((r) => {
            const order = r.payload as Order;
            return order.active || (order.filled > 0 && !order.averagePrice);
          })
          .map((r) => r.id),
      ]);
      for (const id of ordersToRead) {
        if (!open.items.some((o) => o.id === id)) {
          try {
            const order = await secure.fetchOrder({ orderId: id });
            open.items.push(order);
          } catch (error) {
            const prior = (previous.data ?? []).find((r) => r.id === id)
              ?.payload as Order | undefined;
            // Optional historical price backfill must not block current balances or orders.
            if (body.orderIds.includes(id) || !prior || prior.active)
              throw error;
          }
        }
      }
      const tradesByAsset = new Map<string, Promise<ClobTrade[]>>();
      function readTrades(assetId: string) {
        let pending = tradesByAsset.get(assetId);
        if (!pending) {
          pending = (async () => {
            const trades: ClobTrade[] = [];
            for await (const page of secure.listAccountTrades({ assetId })) {
              trades.push(...page.items);
              if (trades.length > 10000)
                throw Error(
                  "Слишком много исполнений для одной синхронизации.",
                );
            }
            return trades;
          })();
          tradesByAsset.set(assetId, pending);
        }
        return pending;
      }
      for (const order of open.items) {
        const market = markets.find((m) =>
            m.outcomes.some((o) => o.tokenId === order.assetId),
          ),
          outcome = market?.outcomes.find((o) => o.tokenId === order.assetId);
        if (!market || !outcome) continue;
        const quantity = Number(order.originalSize),
          filled = Number(order.sizeMatched);
        const prior = (previous.data ?? []).find((r) => r.id === order.id)
          ?.payload as Order | undefined;
        let averagePrice = prior?.filled === filled ? prior.averagePrice : 0;
        if (filled > 0 && !averagePrice) {
          try {
            averagePrice = verifiedOrderAverage(
              order,
              await readTrades(order.assetId),
            );
          } catch {
            // Missing execution details must not prevent verified order/balance updates.
            averagePrice = 0;
          }
        }
        orders.push({
          id: order.id,
          batchId:
            body.orderIds.includes(order.id) && body.operationId
              ? body.operationId
              : ((previous.data ?? []).find((r) => r.id === order.id)?.payload
                  ?.batchId ?? order.id),
          walletId: wallet.id,
          marketId: market.id,
          outcomeId: outcome.id,
          side: order.side === "BUY" ? "Buy" : "Sell",
          type:
            order.orderType === "GTC" || order.orderType === "GTD"
              ? "Limit"
              : "Market",
          tif: ["GTD", "FAK", "FOK"].includes(order.orderType)
            ? (order.orderType as "GTD" | "FAK" | "FOK")
            : "GTC",
          price: Number(order.price),
          quantity,
          filled,
          remaining: Math.max(0, quantity - filled),
          status:
            filled >= quantity && quantity > 0
              ? "Filled"
              : /CANCEL/i.test(order.status)
                ? "Cancelled"
                : /EXPIRE/i.test(order.status)
                  ? "Expired"
                  : filled > 0
                    ? "Partial"
                    : "Open",
          active:
            !/CANCEL|EXPIRE|MATCHED|FILLED/i.test(order.status) &&
            filled < quantity,
          feeBps: 0,
          fee: 0,
          averagePrice,
          created: order.createdAt,
          expires: order.expiresAt,
          source: "Polymarket",
          history: [],
          fills: [],
        });
      }
      // Credentials stay in this request; order status comes from authenticated venue reads.
    }

    const result = await admin.rpc("apply_wallet_snapshot", {
      p_workspace: wallet.workspace_id,
      p_wallet: wallet.id,
      p_cash: Number(formatUnits(balance, 6)),
      p_realized: positionsPage.items.reduce(
        (sum, p) => sum + Number(p.realizedPnl),
        0,
      ),
      p_positions: positions,
      p_orders: orders,
      p_markets: markets,
    });
    if (result.error) throw result.error;
    return Response.json({ ok: true }, { headers });
  } catch {
    // No upstream exception/body logging: an SDK error may contain ephemeral API credentials.
    if (walletId) {
      const owned = await auth.client
        .from("wallets")
        .select("workspace_id")
        .eq("id", walletId)
        .single();
      if (owned.data)
        await adminSupabase()
          .from("wallets")
          .update({
            sync_error:
              "Не удалось обновить данные Polymarket. Повторите синхронизацию.",
          })
          .eq("workspace_id", owned.data.workspace_id)
          .eq("id", walletId);
    }
    return Response.json(
      {
        error:
          "Не удалось обновить кошелёк. Проверьте доступность Polymarket и повторите попытку.",
      },
      { status: 502, headers },
    );
  }
}
