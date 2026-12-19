import {
  processBackgroundQueue,
  QueueHalt,
  type BackgroundQueuePorts,
} from "@/domain/background-queue";
import { POLYMARKET_COLLATERAL } from "@/domain/contracts";
import {
  verifiedOrderAverage,
  type ExecutionTrade,
} from "@/domain/order-execution";
import type { OrderQueue, QueuePlan, QueueStep } from "@/domain/order-queue";
import { polymarketEnvironment } from "@/domain/polymarket-environment";
import { clobGrant, savedSessionSchema } from "@/domain/saved-session";
import type { Market } from "@/domain/types";
import {
  createPublicClient,
  createSecureClient,
  OrderSide,
  OrderType,
  type ApiKeyCreds,
  type SignedOrder,
  type Signer,
} from "@polymarket/client";
import { privateKey } from "@polymarket/client/viem";
import "server-only";
import {
  createPublicClient as createChainClient,
  erc20Abi,
  fallback,
  formatUnits,
  hashTypedData,
  http,
  parseUnits,
} from "viem";
import { privateKeyToAddress } from "viem/accounts";
import { polygon } from "viem/chains";
import { openSession, sealSession } from "./session-cipher";
import { adminSupabase } from "./supabase/admin";
import { readOwnerSessionKeys, sessionContext } from "./trading-authority";
const timeoutFetch: typeof fetch = (u, i) =>
  fetch(u, { ...i, signal: AbortSignal.timeout(8000) });
const payloadContext = (q: OrderQueue) =>
  JSON.stringify([
    "polydesk-queue-order-v1",
    q.plan.user,
    q.workspace_id,
    q.id,
    q.cursor,
  ]);
const db = <T>(result: { data: T; error: unknown }) => {
  if (result.error) throw Error("Queue storage unavailable");
  return result.data;
};

async function account(plan: QueuePlan, step: QueueStep) {
  const admin = adminSupabase();
  const [wallet, workspace, proof, saved] = await Promise.all([
    admin
      .from("wallets")
      .select("*")
      .eq("workspace_id", plan.workspace)
      .eq("id", step.walletId)
      .single(),
    admin
      .from("workspaces")
      .select("owner_id,preferences")
      .eq("id", plan.workspace)
      .single(),
    admin
      .from("wallet_connections")
      .select("address,signer_address")
      .eq("workspace_id", plan.workspace)
      .eq("wallet_id", step.walletId)
      .single(),
    admin
      .from("trading_session_vault")
      .select("*")
      .eq("workspace_id", plan.workspace)
      .eq("wallet_id", step.walletId)
      .eq("user_id", plan.user)
      .maybeSingle(),
  ]);
  const w = db(wallet),
    ws = db(workspace),
    p = db(proof),
    row = db(saved);
  if (
    !w ||
    !ws ||
    ws.owner_id !== plan.user ||
    w.address.toLowerCase() !== step.address.toLowerCase() ||
    w.signer_address.toLowerCase() !== step.owner.toLowerCase() ||
    !p ||
    p.address.toLowerCase() !== step.address.toLowerCase() ||
    p.signer_address.toLowerCase() !== step.owner.toLowerCase()
  )
    throw new QueueHalt(
      "Адрес или владелец аккаунта изменился. Очередь приостановлена.",
    );
  if (
    !row ||
    row.address.toLowerCase() !== step.address.toLowerCase() ||
    row.owner_address.toLowerCase() !== step.owner.toLowerCase()
  )
    throw new QueueHalt(
      `Восстановите постоянный торговый доступ «${step.name}».`,
    );
  const secret = savedSessionSchema.parse(
    openSession(
      row.ciphertext,
      sessionContext(plan.user, w),
      process.env.TRADING_VAULT_KEY,
    ),
  );
  const signerAddress = privateKeyToAddress(secret.key as `0x${string}`);
  if (
    signerAddress.toLowerCase() !== row.session_address.toLowerCase() ||
    signerAddress.toLowerCase() === step.owner.toLowerCase()
  )
    throw new QueueHalt("Сохранённый ключ не является торговой сессией.");
  const refuse = async () => {
    throw Error("Owner signing disabled");
  };
  const ownerSigner: Signer = {
    getAddress: async () =>
      step.owner as Awaited<ReturnType<Signer["getAddress"]>>,
    signMessage: refuse,
    signTypedData: refuse,
    sendTransaction: refuse,
  };
  const reader = await createSecureClient({
    environment: polymarketEnvironment,
    wallet: step.address,
    signer: ownerSigner,
    credentials: secret.ownerCredentials as ApiKeyCreds,
    fetch: timeoutFetch,
  });
  async function ready() {
    if (!w.enabled || w.archived_at || w.kind !== "injected")
      throw new QueueHalt(`Торговля на аккаунте «${step.name}» выключена.`);
    if (Date.parse(row.valid_until) <= Date.now() + 30000)
      throw new QueueHalt(`Торговый доступ «${step.name}» истёк.`);
    const [grants, region, withdrawals, watch] = await Promise.all([
      readOwnerSessionKeys(w, secret.ownerCredentials as ApiKeyCreds),
      timeoutFetch("https://polymarket.com/api/geoblock", {
        cache: "no-store",
      }).then(async (r) => {
        if (!r.ok) throw Error("Region check unavailable");
        return r.json();
      }),
      admin
        .from("bridge_transfers")
        .select("id")
        .eq("workspace_id", plan.workspace)
        .eq("wallet_id", step.walletId)
        .eq("direction", "Withdrawal")
        .in("status", ["Authorizing", "Submitted", "SourceConfirmed"]),
      admin
        .from("watchlist")
        .select("metadata")
        .eq("workspace_id", plan.workspace)
        .eq("market_id", plan.marketId)
        .maybeSingle(),
    ]);
    if (!clobGrant(grants, signerAddress))
      throw new QueueHalt(
        `Торговое разрешение «${step.name}» отозвано или истекло.`,
      );
    if (region.blocked !== false)
      throw new QueueHalt(
        "Polymarket не разрешает торговлю из региона сервера. Очередь приостановлена.",
      );
    if (db(withdrawals)?.length)
      throw new QueueHalt("Дождитесь завершения вывода с текущего аккаунта.");
    const market = db(watch)?.metadata as Market | undefined;
    if (
      !market ||
      market.status !== "Open" ||
      market.acceptingOrders === false ||
      !market.outcomes.some(
        (o) => o.id === plan.outcomeId && o.tokenId === plan.assetId,
      )
    )
      throw new QueueHalt(
        "Рынок закрыт или удалён из списка. Очередь приостановлена.",
      );
    const publicClient = createPublicClient({
      environment: polymarketEnvironment,
      fetch: timeoutFetch,
    });
    const [book, approvals, closed, cash] = await Promise.all([
      publicClient.fetchOrderBook({ assetId: plan.assetId }),
      publicClient.fetchTradingApprovalsState({ user: step.address }),
      reader.fetchClosedOnlyMode(),
      createChainClient({
        chain: polygon,
        transport: fallback([
          http("https://polygon-bor-rpc.publicnode.com", {
            timeout: 4000,
            retryCount: 0,
          }),
          http("https://polygon-rpc.com", { timeout: 4000, retryCount: 0 }),
        ]),
      }).readContract({
        address: POLYMARKET_COLLATERAL,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [step.address as `0x${string}`],
      }),
    ]);
    if (closed || !approvals.isFullyApproved)
      throw new QueueHalt(`Проверьте разрешения на аккаунте «${step.name}».`);
    if (
      book.tickSize !== plan.tick ||
      Number(book.minOrderSize) > Number(step.size)
    )
      throw new QueueHalt(
        "Шаг цены или минимальный размер рынка изменился. Пересоздайте очередь.",
      );
    if (Number(formatUnits(cash, 6)) < Number(step.budget))
      throw new QueueHalt(`Недостаточно pUSD на аккаунте «${step.name}».`);
    const max = Number(ws?.preferences?.settings?.maxOrder ?? 1000);
    if (!Number.isFinite(max) || Number(step.budget) > max)
      throw new QueueHalt("Сумма превышает текущий лимит заявки в настройках.");
    // Exchange performs the final reservation/fee check against all open orders.
  }
  return { w, row, secret, reader, signerAddress, ready };
}

export async function assertBackgroundQueueAccess(plan: QueuePlan) {
  if (!process.env.QUEUE_WORKER_SECRET)
    throw new QueueHalt(
      "Фоновый обработчик ещё не настроен. Очередь не запущена.",
    );
  const service = db(
    await adminSupabase()
      .from("trade_queue_service")
      .select("enabled")
      .eq("id", true)
      .single(),
  );
  if (!service?.enabled)
    throw new QueueHalt(
      "Фоновый обработчик приостановлен. Очередь не запущена.",
    );
  // No signing, approvals or financial writes. Start is refused unless every account can be restored by the server.
  for (const step of plan.steps) {
    const a = await account(plan, step);
    if (
      !a.w.enabled ||
      a.w.archived_at ||
      Date.parse(a.row.valid_until) <= Date.now() + 30000 ||
      !clobGrant(
        await readOwnerSessionKeys(
          a.w,
          a.secret.ownerCredentials as ApiKeyCreds,
        ),
        a.signerAddress,
      )
    )
      throw new QueueHalt(
        `Включите постоянный торговый доступ «${step.name}».`,
      );
  }
}

function queuePorts(worker: string): BackgroundQueuePorts {
  const admin = adminSupabase();
  const accounts = new Map<string, ReturnType<typeof account>>();
  const current = (q: OrderQueue) => {
    const key = q.id + ":" + q.cursor;
    if (!accounts.has(key))
      accounts.set(key, account(q.plan, q.steps[q.cursor]));
    return accounts.get(key)!;
  };
  return {
    now: () => Date.now(),
    async prepare(q) {
      const a = await current(q);
      await a.ready();
      const delegate = privateKey(a.secret.key as `0x${string}`);
      let orderId: string | undefined;
      const signer: Signer = {
        ...delegate,
        sendTransaction: async () => {
          throw Error("Transactions disabled");
        },
        signMessage: async () => {
          throw Error("Messages disabled");
        },
        async signTypedData(payload) {
          if (
            !["Order", "TypedDataSign"].includes(payload.primaryType) ||
            !payload.types.Order
          )
            throw Error("Only exact CLOB orders may be signed");
          // Use the official SDK's exchange domain and Order schema; viem performs standard EIP-712 hashing.
          orderId = hashTypedData({
            domain: payload.domain,
            types: { Order: payload.types.Order },
            primaryType: "Order",
            message: (payload.primaryType === "TypedDataSign"
              ? payload.message.contents
              : payload.message) as Record<string, unknown>,
          });
          return delegate.signTypedData(payload);
        },
      };
      const client = await createSecureClient({
        environment: polymarketEnvironment,
        wallet: q.steps[q.cursor].address,
        signer,
        credentials: a.secret.credentials as ApiKeyCreds,
        fetch: timeoutFetch,
      });
      if (
        client.account.signerType !== "SESSION_KEY" ||
        client.account.walletType !== 3
      )
        throw new QueueHalt(
          "Фоновая очередь работает только с торговой сессией Deposit Wallet.",
        );
      const order = await client.createLimitOrder({
        assetId: q.plan.assetId,
        side: OrderSide.BUY,
        price: q.plan.price,
        size: q.steps[q.cursor].size,
      });
      if (
        !orderId ||
        order.maker.toLowerCase() !== q.steps[q.cursor].address.toLowerCase() ||
        order.tokenId !== q.plan.assetId ||
        order.side !== OrderSide.BUY ||
        order.orderType !== OrderType.GTC ||
        BigInt(order.takerAmount) !== parseUnits(q.steps[q.cursor].size, 6) ||
        BigInt(order.makerAmount) > parseUnits(q.steps[q.cursor].budget, 6)
      )
        throw new QueueHalt(
          "Подписанная заявка не совпадает с расчётом очереди.",
        );
      return { orderId, order, signer: a.signerAddress, attempts: 0 };
    },
    async persist(q, prepared) {
      return db(
        await admin.rpc("prepare_background_submission", {
          p_id: q.id,
          p_worker: worker,
          p_revision: q.revision,
          p_order_id: prepared.orderId,
          p_ciphertext: sealSession(
            prepared.order,
            payloadContext(q),
            process.env.TRADING_VAULT_KEY,
          ),
          p_signer: prepared.signer,
        }),
      ) as OrderQueue | null;
    },
    async submission(q) {
      const row = db(
        await admin
          .from("trade_queue_submissions")
          .select("*")
          .eq("queue_id", q.id)
          .eq("step", q.cursor)
          .maybeSingle(),
      );
      return row
        ? {
            orderId: row.order_id,
            order: openSession(
              row.ciphertext,
              payloadContext(q),
              process.env.TRADING_VAULT_KEY,
            ) as SignedOrder,
            signer: row.signer,
            attempts: row.post_attempts,
            lastPostedAt: row.last_posted_at ?? undefined,
          }
        : null;
    },
    async fetchOrder(q, id) {
      try {
        return await (await current(q)).reader.fetchOrder({ orderId: id });
      } catch (e) {
        if (
          (e as { status?: number }).status === 404 ||
          (e as { statusCode?: number }).statusCode === 404
        )
          return null;
        throw e;
      }
    },
    async confirmedAverage(q, order) {
      if (Number(order.sizeMatched) <= 0) return 0;
      const trades: ExecutionTrade[] = [];
      for await (const page of (await current(q)).reader.listAccountTrades({
        assetId: q.plan.assetId,
      })) {
        trades.push(...page.items);
        if (trades.length > 20000) throw Error("Trade pagination limit");
      }
      return verifiedOrderAverage(order, trades);
    },
    async mayPost(q) {
      await (await current(q)).ready();
      return !!db(
        await admin.rpc("mark_background_post", {
          p_id: q.id,
          p_worker: worker,
          p_step: q.cursor,
        }),
      );
    },
    async post(q, submission) {
      const a = await current(q);
      if (submission.signer.toLowerCase() !== a.signerAddress.toLowerCase())
        throw new QueueHalt(
          "Торговый ключ изменился. Сохранённая заявка не переподписывается.",
        );
      const client = await createSecureClient({
        environment: polymarketEnvironment,
        wallet: q.steps[q.cursor].address,
        signer: privateKey(a.secret.key as `0x${string}`),
        credentials: a.secret.credentials as ApiKeyCreds,
        fetch: timeoutFetch,
      });
      try {
        const result = await client.postOrder(submission.order);
        if (!result.ok)
          throw new QueueHalt(
            "Polymarket отклонил сохранённую заявку. Проверьте аккаунт и её ID.",
          );
        if (result.orderId.toLowerCase() !== submission.orderId.toLowerCase())
          throw new QueueHalt(
            "ID заявки отличается от сохранённого. Очередь требует проверки.",
          );
      } catch (e) {
        if (e instanceof QueueHalt) throw e;
        const code =
          (e as { status?: number }).status ??
          (e as { statusCode?: number }).statusCode;
        const message = e instanceof Error ? e.message : "";
        if (
          code &&
          code >= 400 &&
          code < 500 &&
          ![408, 429].includes(code) &&
          !/duplicat/i.test(message)
        )
          throw new QueueHalt(
            "Polymarket отклонил сохранённую заявку. Новая заявка не создаётся.",
          );
        throw Error(
          "Проверяем сохранённый ID заявки после задержки ответа. Повторной заявки с другим ID не будет.",
        );
      }
    },
    async cancel(q, id) {
      await (await current(q)).reader.cancelOrders({ orderIds: [id] });
    },
    async save(q, patch, order) {
      return db(
        await admin.rpc("update_background_queue", {
          p_id: q.id,
          p_worker: worker,
          p_revision: q.revision,
          p_status: patch.status ?? q.status,
          p_cursor: patch.cursor ?? q.cursor,
          p_steps: patch.steps ?? q.steps,
          p_order: order ?? null,
        }),
      ) as OrderQueue | null;
    },
  };
}

export async function runBackgroundQueues(id?: string) {
  const admin = adminSupabase(),
    worker = crypto.randomUUID(),
    started = Date.now();
  let processed = 0;
  db(
    await admin
      .from("trade_queue_service")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", true),
  );
  while (Date.now() - started < 35000 && processed < 4) {
    const q = db(
      await admin.rpc("lease_background_queue", {
        p_worker: worker,
        p_id: id ?? null,
      }),
    ) as OrderQueue | null;
    if (!q?.id) break;
    let error: string | null = null;
    try {
      await processBackgroundQueue(q, queuePorts(worker));
    } catch (e) {
      error =
        e instanceof QueueHalt
          ? e.message
          : "Не удалось проверить Polymarket. Сервер продолжит проверку сохранённой заявки.";
      if (e instanceof QueueHalt) {
        const fresh = db(
          await admin.from("trade_queues").select("*").eq("id", q.id).single(),
        ) as OrderQueue;
        if (fresh.status === "Running")
          await queuePorts(worker)
            .save(fresh, { status: "NeedsReview" })
            .catch(() => {});
      }
    } finally {
      db(
        await admin.rpc("release_background_queue", {
          p_id: q.id,
          p_worker: worker,
          p_delay: error ? 30 : 10,
          p_error: error,
        }),
      );
    }
    processed++;
    if (id) break;
  }
  return { processed };
}
