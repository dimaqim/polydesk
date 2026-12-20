import {
  bridgeQuoteSchema,
  bridgeIsFinal,
  fundingNetwork,
  type BridgePlan,
} from "@/domain/bridge";
import {
  transferredAmount as received,
  settlementReport,
} from "@/domain/bridge-settlement";
import { POLYMARKET_COLLATERAL } from "@/domain/contracts";
import { bridgeRequest, supportedFundingAsset } from "@/lib/bridge";
import { polygonClient } from "@/lib/polygon";
import { sameOrigin } from "@/lib/request-origin";
import { adminSupabase } from "@/lib/supabase/admin";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { createPublicClient as venueClient } from "@polymarket/client";
import { fetchTransaction } from "@polymarket/client/actions";
import {
  createPublicClient,
  erc20Abi,
  http,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { z } from "zod";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const prepare = z.object({
  action: z.literal("prepare"),
  id: z.string().uuid(),
  walletId: z.string().min(1).max(100),
  source: address,
  chainId: z.number().int(),
  token: address.optional(),
  amount: z.string().regex(/^\d{1,9}(\.\d{1,6})?$/),
  direction: z.enum(["Deposit", "Withdrawal"]).default("Deposit"),
});
const submit = z.object({
  action: z.enum(["submitted", "refresh", "authorize", "cancel"]),
  id: z.string().uuid(),
  hash: z
    .string()
    .regex(/^0x[0-9a-fA-F]{64}$/)
    .optional(),
  relayerId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,200}$/)
    .optional(),
});
const sourceConfirmed = new Set([
  "SourceConfirmed",
  "BridgeCompleted",
  "Completed",
]);
const isWithdrawal = (p: BridgePlan) => p.direction === "Withdrawal";
export async function GET() {
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  const { data, error } = await auth.client
    .from("bridge_transfers")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(100);
  return error
    ? Response.json(
        { error: "Журнал переводов недоступен." },
        { status: 503, headers },
      )
    : Response.json({ transfers: data }, { headers });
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
    const b = z
      .discriminatedUnion("action", [prepare, submit])
      .parse(await request.json());
    const admin = adminSupabase();
    async function requireWithdrawable(
      walletId: string,
      walletAddress: string,
      amount: bigint,
    ) {
      const [cash, orders, queues] = await Promise.all([
        polygonClient().readContract({
          address: POLYMARKET_COLLATERAL,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [walletAddress as Address],
        }),
        auth!.client.from("orders").select("payload").eq("wallet_id", walletId),
        auth!.client
          .from("trade_queues")
          .select("steps")
          .not("status", "in", "(Stopped,Completed)"),
      ]);
      if (orders.error || queues.error)
        throw Error("Не удалось проверить активные заявки и очередь.");
      if (
        queues.data.some((q) =>
          (q.steps as { walletId: string }[]).some(
            (s) => s.walletId === walletId,
          ),
        )
      )
        throw Error(
          "Сначала остановите очередь заявок этого счёта и дождитесь отмены текущей заявки.",
        );
      const reserved = orders.data.reduce(
        (n, row) =>
          n +
          (row.payload.active && row.payload.side === "Buy"
            ? BigInt(
                Math.ceil(
                  Number(row.payload.remaining) *
                    Number(row.payload.price) *
                    1e6,
                ),
              )
            : 0n),
        0n,
      );
      if (amount + reserved > cash)
        throw Error(
          "Недостаточно свободного pUSD. Средства активных заявок зарезервированы; сначала отмените ненужные заявки.",
        );
    }
    if (b.action === "prepare") {
      const { data: w } = await auth.client
        .from("wallets")
        .select("*")
        .eq("id", b.walletId)
        .single();
      if (!w || w.archived_at)
        return Response.json(
          { error: "Кошелёк не найден." },
          { status: 404, headers },
        );
      const { data: proof } = await auth.client
        .from("wallet_connections")
        .select("*")
        .eq("workspace_id", w.workspace_id)
        .eq("wallet_id", w.id)
        .maybeSingle();
      if (
        !proof ||
        proof.address.toLowerCase() !== w.address.toLowerCase() ||
        proof.signer_address.toLowerCase() !== w.signer_address.toLowerCase()
      )
        throw Error(
          "Сначала подтвердите торговый счёт: «Кошельки → Настроить API → Подтвердить владельца для пополнения».",
        );
      const amount = parseUnits(b.amount, 6),
        withdraw = b.direction === "Withdrawal";
      if (amount <= 0n) throw Error("Введите положительную сумму.");
      if (
        b.source.toLowerCase() === zeroAddress ||
        b.source.toLowerCase() === w.address.toLowerCase()
      )
        throw Error("Main и торговый адрес должны отличаться.");
      const source = withdraw ? w.address : b.source,
        recipient = withdraw ? b.source : w.address;
      const selectedAsset = fundingNetwork(b.chainId, b.token);
      if (withdraw && selectedAsset.symbol !== "USDC")
        throw Error("Для вывода выберите native USDC в сети получения.");
      const { data: old } = await auth.client
        .from("bridge_transfers")
        .select("*")
        .eq("id", b.id)
        .maybeSingle();
      if (old) {
        if (
          (old.direction ?? "Deposit") !== b.direction ||
          old.wallet_id !== b.walletId ||
          old.source_address.toLowerCase() !== source.toLowerCase() ||
          old.recipient_address.toLowerCase() !== recipient.toLowerCase() ||
          old.amount_base_units !== amount.toString() ||
          (withdraw ? old.destination_chain_id : old.chain_id) !== b.chainId ||
          (withdraw
            ? old.destination_token_address
            : old.token_address
          )?.toLowerCase() !== selectedAsset.token.toLowerCase()
        )
          throw Error("Параметры ранее созданного перевода отличаются.");
        return Response.json({ plan: old }, { headers });
      }
      const network = await supportedFundingAsset(
        b.chainId,
        selectedAsset.token,
      );
      if (withdraw) await requireWithdrawable(w.id, w.address, amount);
      const fromChain = withdraw ? 137 : b.chainId,
        fromToken = withdraw ? POLYMARKET_COLLATERAL : network.token,
        toChain = withdraw ? b.chainId : 137,
        toToken = withdraw ? network.token : POLYMARKET_COLLATERAL;
      const quote = bridgeQuoteSchema.parse(
        await bridgeRequest("/quote", {
          fromAmountBaseUnit: amount.toString(),
          fromChainId: String(fromChain),
          fromTokenAddress: fromToken,
          recipientAddress: recipient,
          toChainId: String(toChain),
          toTokenAddress: toToken,
        }),
      );
      if (quote.estInputUsd < network.min)
        throw Error(
          `Минимальная сумма для сети ${network.chain.name}: ${network.min} $.`,
        );
      if (quote.estOutputUsd <= 0 || quote.estFeeBreakdown.minReceived <= 0)
        throw Error("Мост не предложил доступный маршрут.");
      // Withdrawal addresses must be generated at send time, not during quote review.
      const route = withdraw
        ? zeroAddress
        : z
            .object({ address: z.object({ evm: address }) })
            .parse(await bridgeRequest("/deposit", { address: w.address }))
            .address.evm;
      if (
        !withdraw &&
        (route.toLowerCase() === source.toLowerCase() ||
          route.toLowerCase() === recipient.toLowerCase())
      )
        throw Error("Мост вернул некорректный адрес.");
      const { data, error } = await admin
        .from("bridge_transfers")
        .insert({
          id: b.id,
          workspace_id: w.workspace_id,
          wallet_id: w.id,
          direction: b.direction,
          source_address: source,
          trading_address: w.address,
          recipient_address: recipient,
          bridge_address: route,
          chain_id: fromChain,
          token_address: fromToken,
          destination_chain_id: toChain,
          destination_token_address: toToken,
          amount_base_units: amount.toString(),
          quote,
        })
        .select()
        .single();
      if (error)
        throw Error(
          "Маршрут не сохранён. Средства не отправлены; повторите подготовку.",
        );
      return Response.json({ plan: data }, { headers });
    }
    const { data: p } = await auth.client
      .from("bridge_transfers")
      .select("*")
      .eq("id", b.id)
      .single();
    if (!p)
      return Response.json(
        { error: "Перевод не найден." },
        { status: 404, headers },
      );
    let plan = p as BridgePlan;
    if (b.action === "authorize") {
      if (
        plan.status !== "Prepared" ||
        plan.transaction_hash ||
        plan.relayer_id
      )
        throw Error(
          "Перевод уже ожидает подписи или отправлен. Обновите его статус, не отправляйте повторно.",
        );
      if (Date.now() - Date.parse(plan.created_at) > 120000)
        throw Error("Расчёт устарел. Рассчитайте перевод ещё раз.");
      const locked = await admin
        .from("bridge_transfers")
        .update({ status: "Authorizing", updated_at: new Date().toISOString() })
        .eq("id", plan.id)
        .eq("status", "Prepared")
        .is("transaction_hash", null)
        .is("relayer_id", null)
        .select()
        .single();
      if (locked.error || !locked.data)
        throw Error("Этот перевод уже подтверждается в другой вкладке.");
      plan = locked.data as BridgePlan;
      if (isWithdrawal(plan)) {
        try {
          await requireWithdrawable(
            plan.wallet_id,
            plan.trading_address,
            BigInt(plan.amount_base_units),
          );
          const route = z.object({ address: z.object({ evm: address }) }).parse(
            await bridgeRequest("/withdraw", {
              address: plan.trading_address,
              toChainId: String(plan.destination_chain_id),
              toTokenAddress: plan.destination_token_address,
              recipientAddr: plan.recipient_address,
            }),
          );
          if (
            [plan.source_address, plan.recipient_address, zeroAddress].some(
              (a) => a?.toLowerCase() === route.address.evm.toLowerCase(),
            )
          )
            throw Error("Мост вернул некорректный адрес.");
          const saved = await admin
            .from("bridge_transfers")
            .update({ bridge_address: route.address.evm })
            .eq("id", plan.id)
            .eq("status", "Authorizing")
            .select()
            .single();
          if (saved.error) throw Error();
          plan = saved.data as BridgePlan;
        } catch {
          await admin
            .from("bridge_transfers")
            .update({ status: "Prepared" })
            .eq("id", plan.id)
            .eq("status", "Authorizing")
            .is("relayer_id", null)
            .is("transaction_hash", null);
          throw Error(
            "Не удалось создать адрес вывода. Средства не отправлены; повторите расчёт.",
          );
        }
      }
      return Response.json({ plan }, { headers });
    }
    if (b.action === "cancel") {
      const { data, error } = await admin
        .from("bridge_transfers")
        .update({ status: "Prepared", updated_at: new Date().toISOString() })
        .eq("id", plan.id)
        .eq("status", "Authorizing")
        .is("transaction_hash", null)
        .is("relayer_id", null)
        .select()
        .single();
      if (error)
        throw Error(
          "Операция уже передана в сеть. Обновите статус перед повторной отправкой.",
        );
      return Response.json({ plan: data }, { headers });
    }
    if (b.action === "submitted") {
      if (!b.hash && !b.relayerId)
        throw Error("Нужен хеш транзакции или идентификатор Relayer.");
      if (
        (plan.transaction_hash &&
          b.hash &&
          plan.transaction_hash.toLowerCase() !== b.hash.toLowerCase()) ||
        (plan.relayer_id && b.relayerId && plan.relayer_id !== b.relayerId)
      )
        throw Error(
          "У перевода уже есть другая транзакция. Повторная отправка запрещена.",
        );
      if (!["Completed", "BridgeCompleted", "Failed"].includes(plan.status)) {
        const patch = {
          ...(b.hash ? { transaction_hash: b.hash } : {}),
          ...(b.relayerId ? { relayer_id: b.relayerId } : {}),
          status: sourceConfirmed.has(plan.status) ? plan.status : "Submitted",
          updated_at: new Date().toISOString(),
        };
        let update = admin
          .from("bridge_transfers")
          .update(patch)
          .eq("id", plan.id)
          .eq("status", plan.status);
        update = plan.transaction_hash
          ? update.eq("transaction_hash", plan.transaction_hash)
          : update.is("transaction_hash", null);
        update = plan.relayer_id
          ? update.eq("relayer_id", plan.relayer_id)
          : update.is("relayer_id", null);
        const saved = await update.select().single();
        if (saved.error)
          throw Error(
            "Не удалось сохранить подтверждение. Не отправляйте повторно; восстановите статус по хешу или Relayer ID.",
          );
        plan = saved.data as BridgePlan;
      }
    }
    if (bridgeIsFinal(plan.status)) return Response.json({ plan }, { headers });
    if (!plan.transaction_hash && plan.relayer_id) {
      try {
        const transaction = await fetchTransaction(
          venueClient({
            fetch: (u, i) =>
              fetch(u, { ...i, signal: AbortSignal.timeout(10000) }),
          }),
          { transactionId: plan.relayer_id },
        );
        if (transaction.transactionHash) {
          const saved = await admin
            .from("bridge_transfers")
            .update({ transaction_hash: transaction.transactionHash })
            .eq("id", plan.id)
            .is("transaction_hash", null)
            .select()
            .single();
          if (!saved.error) plan = saved.data as BridgePlan;
        } else if (
          ["STATE_FAILED", "STATE_INVALID"].includes(transaction.state)
        ) {
          const failed = await admin
            .from("bridge_transfers")
            .update({ status: "Failed" })
            .eq("id", plan.id)
            .is("transaction_hash", null)
            .select()
            .single();
          if (!failed.error)
            return Response.json({ plan: failed.data }, { headers });
        }
      } catch {
        /* An unconfirmed relayer operation must never trigger another transfer. */
      }
    }
    if (!plan.transaction_hash) return Response.json({ plan }, { headers });
    let status: BridgePlan["status"] = plan.status;
    // Reuse the persisted, verified source proof; do not wait on its RPC on every poll.
    if (!sourceConfirmed.has(status)) {
      const sourceRpc =
        plan.chain_id === 137
          ? polygonClient()
          : createPublicClient({
              chain: fundingNetwork(plan.chain_id).chain,
              transport: http(undefined, { timeout: 8000, retryCount: 0 }),
            });
      try {
        const receipt = await sourceRpc.getTransactionReceipt({
          hash: plan.transaction_hash as Hex,
        });
        if (receipt.status !== "success") status = "Failed";
        else {
          if (
            received(
              receipt.logs,
              plan.token_address,
              plan.bridge_address,
              plan.source_address,
            ) !== BigInt(plan.amount_base_units)
          )
            throw Error("Транзакция не соответствует маршруту перевода.");
          const block = await sourceRpc.getBlock({
            blockHash: receipt.blockHash,
          });
          if (
            Number(block.timestamp) * 1000 <
            Date.parse(plan.created_at) - 30000
          )
            throw Error(
              "Транзакция не соответствует времени подготовки маршрута.",
            );
          if (
            !sourceConfirmed.has(status) &&
            (await sourceRpc.getBlockNumber()) >= receipt.blockNumber + 1n
          )
            status = "SourceConfirmed";
        }
      } catch (e) {
        if (e instanceof Error && /маршрут/.test(e.message)) throw e;
      }
    }
    if (sourceConfirmed.has(status)) {
      try {
        const reported = z
          .object({
            transactions: z.array(
              z.object({
                fromChainId: z.union([z.string(), z.number()]),
                fromTokenAddress: z.string(),
                fromAmountBaseUnit: z.string(),
                toChainId: z.union([z.string(), z.number()]).optional(),
                toTokenAddress: z.string().optional(),
                status: z.string(),
                txHash: z.string().optional(),
                createdTimeMs: z.number().optional(),
              }),
            ),
          })
          .parse(
            await bridgeRequest(
              `/status/${encodeURIComponent(plan.bridge_address)}?limit=100`,
            ),
          );
        for (const t of reported.transactions) {
          const report = settlementReport(plan, t);
          if (!report) continue;
          if (report === "source-reported") {
            if (status !== "Completed") status = "BridgeCompleted";
            continue;
          }
          // A matched COMPLETED report confirms the bridge stage even while
          // its destination receipt is not yet available from our RPC.
          // Only independently verified pUSD logs below can mark it Completed.
          if (status !== "Completed") status = "BridgeCompleted";
          try {
            const destinationRpc =
              (plan.destination_chain_id ?? 137) === 137
                ? polygonClient()
                : createPublicClient({
                    chain: fundingNetwork(plan.destination_chain_id ?? 137)
                      .chain,
                    transport: http(undefined, {
                      timeout: 6000,
                      retryCount: 0,
                    }),
                  });
            const receipt = await destinationRpc.getTransactionReceipt({
              hash: t.txHash as Hex,
            });
            const block = await destinationRpc.getBlock({
              blockHash: receipt.blockHash,
            });
            if (
              receipt.status === "success" &&
              Number(block.timestamp) * 1000 >=
                Date.parse(plan.created_at) - 30000 &&
              received(
                receipt.logs,
                plan.destination_token_address ?? POLYMARKET_COLLATERAL,
                plan.recipient_address ?? plan.trading_address,
              ) >=
                parseUnits(
                  plan.quote.estFeeBreakdown.minReceived.toFixed(6),
                  6,
                ) &&
              (await destinationRpc.getBlockNumber()) >=
                receipt.blockNumber + 1n
            ) {
              status = "Completed";
              break;
            }
          } catch {
            /* Keep the independently confirmed source status. */
          }
        }
      } catch {
        /* Upstream delays preserve the confirmed record; no simulated settlement. */
      }
    }
    const saved = await admin
      .from("bridge_transfers")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", plan.id)
      .eq("status", plan.status)
      .select()
      .single();
    if (saved.error) {
      const latest = await auth.client
        .from("bridge_transfers")
        .select("*")
        .eq("id", plan.id)
        .single();
      if (latest.error) throw Error("Не удалось обновить журнал перевода.");
      return Response.json({ plan: latest.data }, { headers });
    }
    return Response.json({ plan: saved.data }, { headers });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof Error && /^[А-ЯЁ]/.test(e.message)
            ? e.message
            : "Не удалось обработать перевод. Проверьте адреса, сеть, сумму и подключение.",
      },
      { status: 422, headers },
    );
  }
}
