import { z } from "zod";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { sameOrigin } from "@/lib/request-origin";
const headers = { "Cache-Control": "private, no-store" };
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
  const input = z
    .object({
      walletIds: z.array(z.string().min(1).max(100)).min(1).max(100),
      action: z.enum(["remove", "restore"]),
    })
    .safeParse(await request.json().catch(() => null));
  if (!input.success)
    return Response.json(
      { error: "Выберите подключения кошельков." },
      { status: 422, headers },
    );
  const result = await auth.client.rpc("archive_wallets", {
    p_wallets: [...new Set(input.data.walletIds)],
    p_restore: input.data.action === "restore",
  });
  if (result.error)
    return Response.json(
      {
        error:
          result.error.code === "P0002"
            ? "Сначала остановите очередь, отмените активные заявки, закройте позиции и дождитесь завершения переводов этого счёта."
            : "Не удалось изменить подключение. Обновите список и повторите.",
      },
      { status: 422, headers },
    );
  return Response.json({ changed: result.data }, { headers });
}
