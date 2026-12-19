import { QueueHalt } from "@/domain/background-queue";
import { POLYMARKET_COLLATERAL } from "@/domain/contracts";
import { isRequestedMarket } from "@/domain/market-groups";
import { assertOrderQuantities } from "@/domain/order-quantity";
import {
  observeQueueOrder,
  queueLimit,
  queueSize,
  type OrderQueue,
  type QueuePlan,
} from "@/domain/order-queue";
import type { Market, Order } from "@/domain/types";
import {
  assertBackgroundQueueAccess,
  runBackgroundQueues,
} from "@/lib/background-queue-worker";
import { polygonClient } from "@/lib/polygon";
import { sameOrigin } from "@/lib/request-origin";
import { adminSupabase } from "@/lib/supabase/admin";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { savedClobGrant } from "@/lib/trading-authority";
import {
  createPublicClient,
  createSecureClient,
  type ApiKeyCreds,
  type Signer,
} from "@polymarket/client";
import { after } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { erc20Abi, formatUnits } from "viem";
import { z } from "zod";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const schema = z.object({
  action: z.enum([
    "preview",
    "start",
    "claim",
    "observe",
    "uncertain",
    "pause",
    "resume",
    "stop",
  ]),
  id: z.string().uuid().optional(),
  token: z.string().max(150000).optional(),
  marketId: z.string().min(1).max(200).optional(),
  outcomeId: z.string().min(1).max(200).optional(),
  price: z.string().max(20).optional(),
  allocations: z
    .array(
      z.object({
        walletId: z.string().min(1).max(100),
        amount: z.string().max(20),
      }),
    )
    .min(1)
    .max(100)
    .optional(),
  signer: address.optional(),
  orderId: z.string().min(1).max(200).optional(),
  attempt: z.string().uuid().optional(),
  preparedWalletIds: z.array(z.string().min(1).max(100)).max(100).optional(),
  credentials: z
    .object({
      key: z.string().min(1).max(200),
      secret: z.string().min(1).max(500),
      passphrase: z.string().min(1).max(500),
    })
    .optional(),
});
class QueueError extends Error {}
function requireValue<T>(value: T | undefined | null, message: string): T {
  if (value === null || value === undefined) throw new QueueError(message);
  return value;
}
function mac(value: string) {
  return createHmac(
    "sha256",
    requireValue(process.env.SUPABASE_SECRET_KEY, "Сервер не настроен."),
  )
    .update("polydesk-order-queue-v1:" + value)
    .digest("base64url");
}
function seal(plan: QueuePlan) {
  const body = Buffer.from(JSON.stringify(plan)).toString("base64url");
  return body + "." + mac(body);
}
function unseal(token: string): QueuePlan {
  const [body, sig, extra] = token.split(".");
  if (
    !body ||
    !sig ||
    extra ||
    sig.length !== mac(body).length ||
    !timingSafeEqual(Buffer.from(sig), Buffer.from(mac(body)))
  )
    throw new QueueError("Расчёт очереди изменён. Проверьте его заново.");
  return JSON.parse(Buffer.from(body, "base64url").toString());
}
export async function GET() {
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  const result = await auth.client
    .from("trade_queues")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(20);
  if (result.error)
    return Response.json(
      { error: "Не удалось прочитать очередь." },
      { status: 502, headers },
    );
  return Response.json({ queues: result.data }, { headers });
}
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
  try {
    const b = schema.parse(await request.json());
    const admin = adminSupabase();
    const ws = await auth.client
      .from("workspaces")
      .select("id,preferences")
      .single();
    const workspace = requireValue(ws.data, "Рабочее пространство не найдено.");
    const publicClient = createPublicClient({
      fetch: (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(15000) }),
    });
    if (b.action === "preview") {
      const allocations = requireValue(b.allocations, "Выберите кошельки.");
      if (
        new Set(allocations.map((a) => a.walletId)).size !== allocations.length
      )
        throw new QueueError("Кошельки не должны повторяться.");
      const m = await auth.client
        .from("watchlist")
        .select("metadata")
        .eq("market_id", requireValue(b.marketId, "Выберите рынок."))
        .single();
      const market = requireValue(
        m.data?.metadata as Market | undefined,
        "Откройте рынок Polymarket.",
      );
      const outcome = requireValue(
        market.outcomes.find((o) => o.id === b.outcomeId),
        "Выберите исход.",
      );
      if (
        market.status !== "Open" ||
        market.acceptingOrders === false ||
        !isRequestedMarket(market) ||
        !outcome.tokenId
      )
        throw new QueueError("Рынок не принимает заявки.");
      const book = await publicClient.fetchOrderBook({
        assetId: outcome.tokenId,
      });
      const price = queueLimit(
        requireValue(b.price, "Введите цену."),
        book.tickSize,
      );
      const wallets = await auth.client
        .from("wallets")
        .select("*")
        .in(
          "id",
          allocations.map((a) => a.walletId),
        );
      if (wallets.error) throw wallets.error;
      const max = Number(workspace.preferences?.settings?.maxOrder ?? 1000);
      const steps = allocations.map((a) => {
        const w = requireValue(
          wallets.data?.find((w) => w.id === a.walletId),
          "Кошелёк не найден.",
        );
        if (
          w.archived_at ||
          !w.enabled ||
          w.kind !== "injected" ||
          !w.signer_address
        )
          throw new QueueError(`Подключите торговый счёт «${w.name}».`);
        if (!Number.isFinite(Number(a.amount)) || Number(a.amount) > max)
          throw new QueueError(
            "Бюджет превышает лимит одной заявки в настройках.",
          );
        const size = queueSize(a.amount, price, Number(book.minOrderSize));
        return {
          walletId: w.id,
          name: w.name,
          address: w.address,
          owner: w.signer_address,
          budget: a.amount,
          ...size,
          status: "Ready" as const,
        };
      });
      const plan: QueuePlan = {
        id: crypto.randomUUID(),
        user: auth.userId,
        workspace: workspace.id,
        expires: Date.now() + 600000,
        issuedAt: new Date().toISOString(),
        marketId: market.id,
        marketName: market.name,
        outcomeId: outcome.id,
        outcomeName: outcome.name,
        assetId: outcome.tokenId,
        price,
        requestedPrice: b.price!,
        tick: book.tickSize,
        steps,
      };
      return Response.json({ plan, token: seal(plan) }, { headers });
    }
    if (b.action === "start") {
      const plan = unseal(requireValue(b.token, "Заново проверьте очередь."));
      if (plan.user !== auth.userId || plan.workspace !== workspace.id)
        throw new QueueError("Расчёт принадлежит другому аккаунту.");
      // A retried start returns its original queue, even after preview expiry.
      const previous = await auth.client
        .from("trade_queues")
        .select("*")
        .eq("id", plan.id)
        .maybeSingle();
      if (previous.data)
        return Response.json({ queue: previous.data }, { headers });
      if (plan.expires < Date.now())
        throw new QueueError("Расчёт устарел. Проверьте очередь заново.");
      const { data: wallets, error } = await auth.client
        .from("wallets")
        .select("id,address,signer_address,enabled")
        .in(
          "id",
          plan.steps.map((s) => s.walletId),
        );
      if (error) throw error;
      if (
        plan.steps.some(
          (s) =>
            !wallets?.some(
              (w) =>
                w.id === s.walletId &&
                w.enabled &&
                w.address === s.address &&
                w.signer_address === s.owner,
            ),
        )
      )
        throw new QueueError(
          "Состав счетов изменён. Проверьте очередь заново.",
        );
      await assertBackgroundQueueAccess(plan);
      const result = await admin
        .from("trade_queues")
        .insert({
          id: plan.id,
          workspace_id: workspace.id,
          plan,
          steps: plan.steps.map((s) => ({
            ...s,
            preSigned: b.preparedWalletIds?.includes(s.walletId) ?? false,
          })),
          status: "Running",
          execution: "server",
        })
        .select()
        .single();
      if (result.error?.code === "23505")
        throw new QueueError(
          "Уже есть незавершённая очередь. Завершите или остановите её.",
        );
      if (result.error) throw result.error;
      after(() =>
        runBackgroundQueues(plan.id)
          .then(() => {})
          .catch(() => {}),
      );
      return Response.json({ queue: result.data }, { headers });
    }
    const result = await auth.client
      .from("trade_queues")
      .select("*")
      .eq("id", requireValue(b.id, "Выберите очередь."))
      .single();
    const q = requireValue(
      result.data as OrderQueue | null,
      "Очередь не найдена.",
    );
    const step = q.steps[q.cursor];
    async function save(patch: Partial<OrderQueue>, order?: Order) {
      const next = await admin.rpc("update_trade_queue", {
        p_id: q.id,
        p_revision: q.revision,
        p_status: patch.status ?? q.status,
        p_cursor: patch.cursor ?? q.cursor,
        p_steps: patch.steps ?? q.steps,
        p_order: order ?? null,
      });
      if (next.error) throw next.error;
      return next.data?.id ? next.data : null;
    }
    async function update(patch: Partial<OrderQueue>, order?: Order) {
      const next = await save(patch, order);
      if (!next)
        return Response.json(
          {
            error: "Состояние очереди изменилось. Обновляем данные.",
            conflict: true,
          },
          { status: 409, headers },
        );
      return Response.json({ queue: next }, { headers });
    }
    if (b.action === "pause") {
      if (q.status !== "Running")
        throw new QueueError("Очередь уже остановлена или на паузе.");
      return update({ status: "Paused" });
    }
    if (b.action === "resume") {
      if (
        (q.status !== "Paused" &&
          !(
            q.execution === "server" &&
            q.status === "NeedsReview" &&
            step?.status === "Ready"
          )) ||
        !step ||
        !["Ready", "Open", "Partial", "Settling"].includes(step.status)
      )
        throw new QueueError("Сначала проверьте результат текущей заявки.");
      return update({ status: "Running" });
    }
    if (b.action === "stop") {
      if (["Stopped", "Completed"].includes(q.status))
        return Response.json({ queue: q }, { headers });
      return update({
        status:
          !step ||
          ["Ready", "Filled", "Cancelled", "Expired"].includes(step.status)
            ? "Stopped"
            : "Stopping",
      });
    }
    if (q.execution === "server")
      throw new QueueError(
        "Эту очередь исполняет сервер. Используйте паузу, продолжение или остановку.",
      );
    if (!step) throw new QueueError("В очереди нет текущей заявки.");
    if (b.action === "uncertain") {
      if (step.attempt !== b.attempt || step.status !== "Submitting")
        throw new QueueError("Шаг очереди уже изменился.");
      return update({
        status: q.status === "Stopping" ? "Stopping" : "NeedsReview",
        steps: q.steps.map((s, i) =>
          i === q.cursor ? { ...s, status: "Uncertain" } : s,
        ),
      });
    }
    const w = await auth.client
      .from("wallets")
      .select("*")
      .eq("id", step.walletId)
      .single();
    const wallet = requireValue(w.data, "Кошелёк не найден.");
    if (
      wallet.address.toLowerCase() !== step.address.toLowerCase() ||
      wallet.signer_address.toLowerCase() !== step.owner.toLowerCase()
    )
      throw new QueueError("Адрес счёта изменён. Остановите очередь.");
    const proof = await auth.client
      .from("wallet_connections")
      .select("address,signer_address")
      .eq("wallet_id", wallet.id)
      .eq("workspace_id", workspace.id)
      .maybeSingle();
    if (
      !proof.data ||
      proof.data.address.toLowerCase() !== step.address.toLowerCase() ||
      proof.data.signer_address.toLowerCase() !== step.owner.toLowerCase()
    )
      throw new QueueError("Подтвердите владельца счёта в «Кошельках».");
    const signerAddress = requireValue(
      b.signer,
      "Переподключите торговую сессию.",
    );
    const credentials = requireValue(
      b.credentials,
      "Переподключите торговую сессию.",
    );
    const refuse = async () => {
      throw Error("Server cannot sign");
    };
    const signer: Signer = {
      getAddress: async () =>
        signerAddress as Awaited<ReturnType<Signer["getAddress"]>>,
      signMessage: refuse,
      signTypedData: refuse,
      sendTransaction: refuse,
    };
    const client = await createSecureClient({
      wallet: wallet.address,
      signer,
      credentials: credentials as ApiKeyCreds,
      fetch: (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(15000) }),
    });
    if (signerAddress.toLowerCase() !== step.owner.toLowerCase()) {
      if (!(await savedClobGrant(auth.userId, wallet, signerAddress)))
        throw new QueueError("Торговая сессия не разрешена владельцем.");
    }
    if (b.action === "claim") {
      if (q.status !== "Running" || step.status !== "Ready")
        return Response.json({ queue: q, claimed: false }, { headers });
      if (!wallet.enabled)
        throw new QueueError("Торговля этим счётом выключена.");
      const withdrawals = await auth.client
        .from("bridge_transfers")
        .select("id")
        .eq("wallet_id", wallet.id)
        .eq("direction", "Withdrawal")
        .in("status", ["Authorizing", "Submitted", "SourceConfirmed"]);
      if (withdrawals.error || withdrawals.data.length)
        throw new QueueError(
          "Дождитесь завершения вывода с этого счёта перед отправкой заявки.",
        );
      const [book, cash, approvals, closed] = await Promise.all([
        publicClient.fetchOrderBook({ assetId: q.plan.assetId }),
        polygonClient().readContract({
          address: POLYMARKET_COLLATERAL,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [wallet.address],
        }),
        publicClient.fetchTradingApprovalsState({ user: wallet.address }),
        client.fetchClosedOnlyMode(),
      ]);
      if (closed || !approvals.isFullyApproved)
        throw new QueueError("Проверьте торговые разрешения счёта.");
      if (
        book.tickSize !== q.plan.tick ||
        Number(book.minOrderSize) > Number(step.size)
      )
        throw new QueueError(
          "Шаг цены или минимальный объём рынка изменился. Остановите и пересоздайте очередь.",
        );
      if (Number(formatUnits(cash, 6)) < Number(step.budget))
        throw new QueueError(`Недостаточно pUSD на счёте «${step.name}».`);
      const attempt = crypto.randomUUID();
      const next = await save({
        steps: q.steps.map((s, i) =>
          i === q.cursor
            ? {
                ...s,
                status: "Submitting",
                attempt,
                signer: signerAddress,
                preSigned:
                  s.preSigned ||
                  b.preparedWalletIds?.includes(s.walletId) ||
                  false,
                claimedAt: new Date().toISOString(),
              }
            : s,
        ),
      });
      return Response.json({ queue: next ?? q, claimed: !!next }, { headers });
    }
    if (b.action === "observe") {
      if (
        !step.attempt ||
        !["Submitting", "Uncertain", "Open", "Partial"].includes(step.status)
      )
        throw new QueueError("Этот шаг не отправлялся.");
      const order = await client.fetchOrder({
        orderId: requireValue(
          step.orderId ?? b.orderId,
          "Введите ID отправленной заявки Polymarket.",
        ),
      });
      const patch = observeQueueOrder(q, order);
      if (
        patch.cursor === q.cursor &&
        patch.status === q.status &&
        JSON.stringify(patch.steps) === JSON.stringify(q.steps)
      )
        return Response.json({ queue: q }, { headers });
      // No estimated fills, cash or P&L are written. Only the independently fetched venue order.
      const quantity = Number(order.originalSize),
        filled = Number(order.sizeMatched);
      const payload: Order = {
        id: order.id,
        batchId: q.id,
        walletId: wallet.id,
        marketId: q.plan.marketId,
        outcomeId: q.plan.outcomeId,
        side: "Buy",
        type: "Limit",
        tif: "GTC",
        price: Number(order.price),
        quantity,
        filled,
        remaining: Math.max(0, quantity - filled),
        status: patch.steps[q.cursor].status as Order["status"],
        active:
          !/CANCEL|EXPIRE|MATCHED|FILLED/.test(order.status) &&
          filled < quantity,
        feeBps: 0,
        fee: 0,
        averagePrice: 0,
        created: order.createdAt,
        source: "Polymarket",
        history: [],
        fills: [],
      };
      assertOrderQuantities(payload);
      return update(patch, payload);
    }
    throw new QueueError("Неизвестное действие.");
  } catch (error) {
    // Never expose or log upstream SDK errors: they can contain request credentials.
    return Response.json(
      {
        error:
          error instanceof QueueError ||
          error instanceof QueueHalt ||
          error instanceof z.ZodError ||
          (error instanceof Error &&
            /^(Введите|Цена|Минимальная|Заявка Polymarket)/.test(error.message))
            ? error instanceof z.ZodError
              ? "Проверьте параметры очереди."
              : error.message
            : "Не удалось проверить данные Polymarket. Повторная отправка заявки не выполнялась.",
      },
      { status: 422, headers },
    );
  }
}
