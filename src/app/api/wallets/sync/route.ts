import { POLYMARKET_COLLATERAL } from "@/domain/contracts";
import { verifiedOrderAverage } from "@/domain/order-execution";
import {
  assertOrderQuantities,
  isBudgetBuyOverfill,
  normalizeBudgetBuy,
} from "@/domain/order-quantity";
import { loadPublicEvent } from "@/domain/public-market";
import { settledHoldingAdjustment } from "@/domain/settled-holding";
import { reconcileSettledOrder } from "@/domain/settled-order";
import type { Market, Order, Position } from "@/domain/types";
import { polygonClient } from "@/lib/polygon";
import { sameOrigin } from "@/lib/request-origin";
import { adminSupabase } from "@/lib/supabase/admin";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { savedClobGrant } from "@/lib/trading-authority";
import {
  type ApiKeyCreds,
  type ClobTrade,
  createPublicClient,
  createSecureClient,
  type OpenOrder,
  PositionStatus,
  type Signer,
  type Position as VenuePosition,
  type WalletOpenOrder,
} from "@polymarket/client";
import { erc20Abi, formatUnits } from "viem";
import { z } from "zod";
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
      fetch: async (url, init) => {
        // Public read endpoints may briefly throttle several accounts. Retry reads only.
        for (let attempt = 0; ; attempt++) {
          try {
            const response = await fetch(url, {
              ...init,
              signal: AbortSignal.timeout(20000),
            });
            if (
              attempt === 0 &&
              (response.status === 429 || response.status >= 500)
            ) {
              await response.body?.cancel();
              await new Promise((resolve) => setTimeout(resolve, 250));
              continue;
            }
            return response;
          } catch (error) {
            if (attempt > 0) throw error;
          }
        }
      },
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
    const { data: existing, error: catalogError } = await auth.client
      .from("watchlist")
      .select("metadata");
    if (catalogError) throw catalogError;
    const storedMarkets = new Map(
      (existing ?? []).map((row) => [
        (row.metadata as Market).id,
        JSON.stringify(row.metadata),
      ]),
    );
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
        false,
      );
      for (const market of result.markets)
        if (!markets.some((m) => m.id === market.id)) markets.push(market);
    }
    const positions: Position[] = [];
    let completedResidualPnl = 0;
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
      const settled = settledHoldingAdjustment(
        position,
        market.status === "Closed",
      );
      if (settled !== null) {
        completedResidualPnl += settled;
        continue;
      }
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
    const previous = await admin
      .from("orders")
      .select("id,payload")
      .eq("workspace_id", wallet.workspace_id)
      .eq("wallet_id", wallet.id);
    if (previous.error) throw previous.error;
    let orderWarning: string | undefined;
    try {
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
          const grant = await savedClobGrant(auth.userId, wallet, body.signer);
          if (
            !proof ||
            proof.address.toLowerCase() !== wallet.address.toLowerCase() ||
            proof.signer_address.toLowerCase() !==
              String(wallet.signer_address).toLowerCase() ||
            !grant
          )
            throw Error("Торговая сессия не разрешена владельцем.");
        }
        const open: { items: (OpenOrder | WalletOpenOrder)[] } = { items: [] };
        const listing =
          secure.account.walletType === 3 &&
          secure.account.signerType === "OWNER"
            ? secure.listWalletOpenOrders({})
            : secure.listOpenOrders({});
        for await (const page of listing) {
          open.items.push(...page.items);
          if (open.items.length > 10000)
            throw Error("Слишком много заявок для одной синхронизации.");
        }
        const ordersToRead = new Set([
          ...body.orderIds,
          ...(previous.data ?? [])
            .filter((r) => {
              const order = r.payload as Order;
              return (
                order.active ||
                (order.filled > 0 && !order.averagePrice) ||
                isBudgetBuyOverfill(order)
              );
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
          if (
            order.makerAddress?.toLowerCase() !== wallet.address.toLowerCase()
          )
            throw Error("Order belongs to another trading wallet.");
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
          const snapshot = normalizeBudgetBuy({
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
          assertOrderQuantities(snapshot);
          orders.push(snapshot);
        }
        // Credentials stay in this request; order status comes from authenticated venue reads.
      }
    } catch {
      // Public holdings are independent of a signer's private order-history availability.
      orderWarning =
        "Баланс и позиции обновлены. История заявок этого подписанта временно недоступна; переподключите торговый доступ и повторите обновление.";
    }

    const stored = (previous.data ?? []).map((row) => row.payload as Order);
    const pending = stored.filter(
      (order) => order.active || (order.filled > 0 && !order.averagePrice),
    );
    if (pending.length) {
      try {
        const assets = new Set(
          pending.flatMap(
            (order) =>
              markets
                .find(
                  (market) =>
                    market.id === order.marketId && market.version !== "v2",
                )
                ?.outcomes.filter((outcome) => outcome.id === order.outcomeId)
                .map((outcome) => outcome.tokenId) ?? [],
          ),
        );
        const recent = await publicClient
          .listTrades({ user: wallet.address, takerOnly: false, pageSize: 100 })
          .firstPage();
        const hashes = [
          ...new Set(
            recent.items
              .filter((trade) => assets.has(trade.assetId))
              .map((trade) => trade.transactionHash)
              .filter((hash) => !!hash),
          ),
        ].slice(0, 12);
        const chain = polygonClient();
        const [head, results] = await Promise.all([
          chain.getBlockNumber(),
          Promise.all(
            hashes.map((hash) =>
              chain.getTransactionReceipt({ hash }).catch(() => undefined),
            ),
          ),
        ]);
        const receipts = results.filter(
          (receipt) => receipt && head >= receipt.blockNumber + 2n,
        );
        for (const old of pending) {
          const current = orders.find((order) => order.id === old.id) ?? old;
          const market = markets.find(
            (market) =>
              market.id === current.marketId && market.version !== "v2",
          );
          const asset = market?.outcomes.find(
            (outcome) => outcome.id === current.outcomeId,
          )?.tokenId;
          if (!asset) continue;
          const recovered = reconcileSettledOrder(
            { ...current, fills: old.fills ?? [] },
            wallet.address,
            asset,
            receipts
              .filter((receipt) => receipt !== undefined)
              .map((receipt) => ({
                receipt,
                time: new Date(
                  recent.items.find(
                    (trade) =>
                      trade.transactionHash === receipt.transactionHash,
                  )!.timestamp,
                ).toISOString(),
              })),
          );
          if (recovered) {
            const index = orders.findIndex(
              (order) => order.id === recovered.id,
            );
            if (index < 0) orders.push(recovered);
            else orders[index] = recovered;
          }
        }
        if (
          orderWarning &&
          pending.every((old) =>
            orders.some((order) => order.id === old.id && !order.active),
          )
        )
          orderWarning = undefined;
      } catch {
        /* Missing public receipts never invent a fill or block verified holdings. */
      }
    }

    const result = await admin.rpc("apply_wallet_snapshot", {
      p_workspace: wallet.workspace_id,
      p_wallet: wallet.id,
      p_cash: Number(formatUnits(balance, 6)),
      p_realized:
        completedResidualPnl +
        positionsPage.items.reduce((sum, p) => sum + Number(p.realizedPnl), 0),
      p_positions: positions,
      p_orders: orders,
      p_markets: markets.filter(
        (market) => storedMarkets.get(market.id) !== JSON.stringify(market),
      ),
    });
    if (result.error) throw result.error;
    if (orderWarning)
      await admin
        .from("wallets")
        .update({ sync_error: orderWarning })
        .eq("workspace_id", wallet.workspace_id)
        .eq("id", wallet.id);
    return Response.json(
      {
        ok: true,
        warning: orderWarning,
        verifiedOrderIds: orders.map((order) => order.id),
      },
      { headers },
    );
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
