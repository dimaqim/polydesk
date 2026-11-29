import { authenticatedSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { sameOrigin } from "@/lib/request-origin";
import { bridgeRequest, supportedFundingAsset } from "@/lib/bridge";
import {
  bridgeQuoteSchema,
  fundingNetwork,
  type BridgePlan,
} from "@/domain/bridge";
import { POLYMARKET_COLLATERAL } from "@/domain/contracts";
import { polygonClient } from "@/lib/polygon";
import {
  createPublicClient,
  http,
  parseUnits,
  decodeEventLog,
  erc20Abi,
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
  amount: z.string().regex(/^\d{1,9}(\.\d{1,6})?$/),
});
const submit = z.object({
  action: z.enum(["submitted", "refresh"]),
  id: z.string().uuid(),
  hash: z
    .string()
    .regex(/^0x[0-9a-fA-F]{64}$/)
    .optional(),
});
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
    if (b.action === "prepare") {
      const { data: w } = await auth.client
        .from("wallets")
        .select("*")
        .eq("id", b.walletId)
        .single();
      if (!w)
        return Response.json(
          { error: "Кошелёк не найден." },
          { status: 404, headers },
        );
      const { data: proof } = await auth.client
        .from("wallet_connections")
        .select("*")
        .eq("wallet_id", w.id)
        .eq("workspace_id", w.workspace_id)
        .maybeSingle();
      if (
        !proof ||
        proof.address.toLowerCase() !== w.address.toLowerCase() ||
        proof.signer_address.toLowerCase() !== w.signer_address.toLowerCase()
      )
        throw Error(
          "Сначала подтвердите торговый счёт на странице «Кошельки».",
        );
      const amount = parseUnits(b.amount, 6);
      if (amount <= 0n) throw Error("Введите положительную сумму.");
      const { data: old } = await auth.client
        .from("bridge_transfers")
        .select("*")
        .eq("id", b.id)
        .maybeSingle();
      if (old) {
        if (
          old.wallet_id !== b.walletId ||
          old.chain_id !== b.chainId ||
          old.source_address.toLowerCase() !== b.source.toLowerCase() ||
          old.amount_base_units !== amount.toString()
        )
          throw Error("Параметры ранее созданного перевода отличаются.");
        return Response.json({ plan: old }, { headers });
      }
      const network = await supportedFundingAsset(b.chainId);
      const quote = bridgeQuoteSchema.parse(
        await bridgeRequest("/quote", {
          fromAmountBaseUnit: amount.toString(),
          fromChainId: String(b.chainId),
          fromTokenAddress: network.token,
          recipientAddress: w.address,
          toChainId: "137",
          toTokenAddress: POLYMARKET_COLLATERAL,
        }),
      );
      if (quote.estInputUsd < network.min)
        throw Error(
          `Минимальное пополнение в сети ${network.chain.name}: ${network.min} $.`,
        );
      if (quote.estOutputUsd <= 0 || quote.estFeeBreakdown.minReceived <= 0)
        throw Error("Мост не предложил доступный маршрут.");
      const route = z
        .object({ address: z.object({ evm: address }) })
        .parse(await bridgeRequest("/deposit", { address: w.address }));
      if (
        route.address.evm.toLowerCase() === w.address.toLowerCase() ||
        route.address.evm.toLowerCase() === b.source.toLowerCase()
      )
        throw Error("Мост вернул некорректный адрес.");
      const plan = {
        id: b.id,
        workspace_id: w.workspace_id,
        wallet_id: w.id,
        source_address: b.source,
        trading_address: w.address,
        bridge_address: route.address.evm,
        chain_id: b.chainId,
        token_address: network.token,
        amount_base_units: amount.toString(),
        quote,
      };
      const { data, error } = await admin
        .from("bridge_transfers")
        .insert(plan)
        .select()
        .single();
      if (error)
        throw Error(
          "Маршрут не сохранён. Перевод не отправлен; повторите подготовку.",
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
    const plan = p as BridgePlan;
    if (b.action === "submitted") {
      if (!b.hash) throw Error("Нужен хеш транзакции.");
      if (
        plan.transaction_hash &&
        plan.transaction_hash.toLowerCase() !== b.hash.toLowerCase()
      )
        throw Error(
          "У перевода уже есть другая транзакция. Повторная отправка запрещена.",
        );
      // A reported hash is not a financial confirmation. Verify the actual receipt below.
      const { error } = await admin
        .from("bridge_transfers")
        .update({
          transaction_hash: b.hash,
          status: "Submitted",
          updated_at: new Date().toISOString(),
        })
        .eq("id", plan.id)
        .is("transaction_hash", null);
      if (error)
        throw Error(
          "Не удалось сохранить хеш. Не отправляйте средства повторно; восстановите статус по хешу.",
        );
      if (!plan.transaction_hash) plan.status = "Submitted";
      plan.transaction_hash = b.hash;
    }
    if (!plan.transaction_hash) return Response.json({ plan }, { headers });
    if (plan.status === "Completed" || plan.status === "Failed")
      return Response.json({ plan }, { headers });
    const { chain } = fundingNetwork(plan.chain_id);
    const rpc = createPublicClient({
      chain,
      transport: http(undefined, { timeout: 10000, retryCount: 0 }),
    });
    let status: BridgePlan["status"] = plan.status;
    try {
      const receipt = await rpc.getTransactionReceipt({
        hash: plan.transaction_hash as Hex,
      });
      if (receipt.status !== "success") status = "Failed";
      else {
        const valid = receipt.logs.some((log) => {
          if (log.address.toLowerCase() !== plan.token_address.toLowerCase())
            return false;
          try {
            const e = decodeEventLog({
              abi: erc20Abi,
              eventName: "Transfer",
              data: log.data,
              topics: log.topics,
            });
            return (
              e.args.from.toLowerCase() === plan.source_address.toLowerCase() &&
              e.args.to.toLowerCase() === plan.bridge_address.toLowerCase() &&
              e.args.value === BigInt(plan.amount_base_units)
            );
          } catch {
            return false;
          }
        });
        if (!valid)
          throw Error("Транзакция не соответствует маршруту перевода.");
        const sourceBlock = await rpc.getBlock({
          blockHash: receipt.blockHash,
        });
        if (
          Number(sourceBlock.timestamp) * 1000 <
          Date.parse(plan.created_at) - 30000
        )
          throw Error(
            "Транзакция не соответствует времени подготовки маршрута.",
          );
        const block = await rpc.getBlockNumber();
        if (block >= receipt.blockNumber + 1n) status = "SourceConfirmed";
      }
    } catch (error) {
      if (error instanceof Error && /маршрут/.test(error.message)) throw error;
    }
    const { data: updated, error } = await admin
      .from("bridge_transfers")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", plan.id)
      .select()
      .single();
    if (error) throw Error("Не удалось обновить журнал перевода.");
    let bridgeStatus: unknown = null;
    if (status === "SourceConfirmed") {
      try {
        bridgeStatus = await bridgeRequest(
          `/status/${encodeURIComponent(plan.bridge_address)}?limit=50`,
        );
        const reported = z
          .object({
            transactions: z.array(
              z.object({
                fromChainId: z.union([z.string(), z.number()]),
                fromTokenAddress: z.string(),
                fromAmountBaseUnit: z.string(),
                status: z.string(),
                txHash: z.string().optional(),
                createdTimeMs: z.number().optional(),
              }),
            ),
          })
          .safeParse(bridgeStatus);
        const candidates = reported.success
          ? reported.data.transactions.filter(
              (t) =>
                t.status === "COMPLETED" &&
                Number(t.fromChainId) === plan.chain_id &&
                t.fromTokenAddress.toLowerCase() ===
                  plan.token_address.toLowerCase() &&
                t.fromAmountBaseUnit === plan.amount_base_units &&
                t.txHash &&
                /^0x[0-9a-fA-F]{64}$/.test(t.txHash) &&
                t.createdTimeMs !== undefined &&
                t.createdTimeMs >= Date.parse(plan.created_at) - 30000,
            )
          : [];
        for (const candidate of candidates.slice(0, 3)) {
          try {
            // A bridge label alone is not settlement. Independently verify its Polygon receipt.
            const destination = await polygonClient().getTransactionReceipt({
              hash: candidate.txHash as Hex,
            });
            if (destination.status !== "success") continue;
            const block = await polygonClient().getBlock({
              blockHash: destination.blockHash,
            });
            if (
              Number(block.timestamp) * 1000 <
              Date.parse(plan.created_at) - 30000
            )
              continue;
            let received = 0n;
            for (const log of destination.logs) {
              if (
                log.address.toLowerCase() !==
                POLYMARKET_COLLATERAL.toLowerCase()
              )
                continue;
              try {
                const e = decodeEventLog({
                  abi: erc20Abi,
                  eventName: "Transfer",
                  data: log.data,
                  topics: log.topics,
                });
                if (
                  e.args.to.toLowerCase() === plan.trading_address.toLowerCase()
                )
                  received += e.args.value;
              } catch {
                /* Other token events. */
              }
            }
            if (
              received <= 0n ||
              received <
                parseUnits(String(plan.quote.estFeeBreakdown.minReceived), 6)
            )
              continue;
            if (
              (await polygonClient().getBlockNumber()) <
              destination.blockNumber + 1n
            )
              continue;
            const admin = adminSupabase();
            const completed = await admin
              .from("bridge_transfers")
              .update({
                status: "Completed",
                updated_at: new Date().toISOString(),
              })
              .eq("id", plan.id)
              .select()
              .single();
            if (completed.error) throw completed.error;
            return Response.json({ plan: completed.data }, { headers });
          } catch {
            /* Wait for independently verifiable destination settlement. */
          }
        }
      } catch {
        /* Keep verified source status when bridge is unavailable. */
      }
    }
    return Response.json({ plan: updated, bridgeStatus }, { headers });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error && /^[А-ЯЁ]/.test(error.message)
            ? error.message
            : "Не удалось подготовить перевод. Проверьте сеть, сумму и подключение.",
      },
      { status: 422, headers },
    );
  }
}
