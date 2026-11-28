import { sameOrigin } from "@/lib/request-origin";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { polygonClient } from "@/lib/polygon";
import { POLYMARKET_COLLATERAL } from "@/domain/contracts";
import { decodeEventLog, erc20Abi, formatUnits } from "viem";
import { z } from "zod";
export const maxDuration = 60;
const schema = z.object({
  walletId: z.string().min(1).max(100),
  transactionHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  direction: z.enum(["Deposit", "Withdrawal"]),
  batchId: z.string().uuid(),
});
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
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
    const input = schema.parse(await request.json());
    const wallet = await auth.client
      .from("wallets")
      .select("id,address,workspace_id")
      .eq("id", input.walletId)
      .single();
    if (wallet.error || !wallet.data)
      return Response.json(
        { error: "Кошелёк не найден." },
        { status: 404, headers },
      );
    const receipt = await polygonClient().waitForTransactionReceipt({
      hash: input.transactionHash as `0x${string}`,
      confirmations: 2,
      timeout: 45000,
    });
    if (receipt.status !== "success") throw Error();
    let amount = 0;
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== POLYMARKET_COLLATERAL.toLowerCase())
        continue;
      try {
        const event = decodeEventLog({
          abi: erc20Abi,
          data: log.data,
          topics: log.topics,
          eventName: "Transfer",
        });
        const involved =
          input.direction === "Deposit" ? event.args.to : event.args.from;
        if (involved.toLowerCase() === wallet.data.address.toLowerCase())
          amount += Number(formatUnits(event.args.value, 6));
      } catch {
        /* Ignore non-transfer logs. */
      }
    }
    if (amount <= 0) throw Error();
    const id = `${wallet.data.id}:${input.transactionHash}`;
    const payload = {
      id,
      batchId: input.batchId,
      walletId: wallet.data.id,
      direction: input.direction,
      amount,
      fee: 0,
      status: "Completed",
      time: new Date(
        Number(
          (await polygonClient().getBlock({ blockHash: receipt.blockHash }))
            .timestamp,
        ) * 1000,
      ).toISOString(),
      txHash: input.transactionHash,
    };
    const admin = adminSupabase();
    const result = await admin.from("funding_operations").upsert(
      {
        workspace_id: wallet.data.workspace_id,
        wallet_id: wallet.data.id,
        id,
        transaction_hash: input.transactionHash,
        payload,
      },
      { onConflict: "workspace_id,id" },
    );
    if (result.error) throw result.error;
    return Response.json({ ok: true, id }, { headers });
  } catch {
    return Response.json(
      {
        error:
          "Транзакция пока не подтверждена или не соответствует выбранному переводу. Обновите статус перед повторной отправкой.",
      },
      { status: 422, headers },
    );
  }
}
