import { authenticatedSupabase } from "@/lib/supabase/server";
import { listFundingAssets } from "@/lib/bridge";
export const maxDuration = 30;
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  if (!(await authenticatedSupabase()))
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  try {
    return Response.json({ assets: await listFundingAssets() }, { headers });
  } catch {
    return Response.json(
      {
        error:
          "Не удалось проверить поддержку USDC в мосте Polymarket. Перед отправкой доступность будет проверена повторно.",
      },
      { status: 502, headers },
    );
  }
}
