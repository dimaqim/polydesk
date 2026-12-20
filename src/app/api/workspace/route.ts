import { workspaceDocument, workspaceFromCloud } from "@/domain/cloud";
import { emptyWorkspace } from "@/domain/empty";
import { migrate } from "@/domain/persistence";
import { sameOrigin } from "@/lib/request-origin";
import { authenticatedSupabase } from "@/lib/supabase/server";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const started = performance.now();
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  if (new URL(request.url).searchParams.get("version") === "1") {
    const { data, error } = await auth.client
      .from("workspaces")
      .select("id,revision,updated_at")
      .eq("owner_id", auth.userId)
      .single();
    return error
      ? Response.json(
          { error: "Не удалось проверить версию пространства." },
          { status: 503, headers },
        )
      : Response.json(data, { headers });
  }
  const authorized = performance.now();
  const { data, error } = await auth.client.rpc("get_workspace");
  const read = performance.now();
  if (error)
    return Response.json(
      { error: "Не удалось загрузить пространство из Supabase." },
      { status: 503, headers },
    );
  try {
    const workspace = workspaceFromCloud(data);
    return Response.json(
      { ...data, orders: workspace.data.orders },
      {
        headers: {
          ...headers,
          "Server-Timing": `auth;dur=${(authorized - started).toFixed(1)},db;dur=${(read - authorized).toFixed(1)},validate;dur=${(performance.now() - read).toFixed(1)}`,
        },
      },
    );
  } catch {
    return Response.json(
      {
        error:
          "Сохранённые данные требуют проверки. Обратитесь к администратору.",
      },
      { status: 422, headers },
    );
  }
}
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return Response.json(
      { error: "Недопустимый источник запроса." },
      { status: 403, headers },
    );
  const auth = await authenticatedSupabase();
  if (!auth)
    return Response.json(
      { error: "Войдите в аккаунт." },
      { status: 401, headers },
    );
  if (Number(request.headers.get("content-length") ?? 0) > 10000000)
    return Response.json(
      { error: "Слишком большой запрос." },
      { status: 413, headers },
    );
  try {
    const { document, revision } = await request.json();
    if (!Number.isSafeInteger(revision) || revision < 0) throw Error();
    const state = migrate({
      ...emptyWorkspace(),
      ...document.preferences,
      wallets: document.wallets.map((w: Record<string, unknown>) => ({
        ...w,
        connectionStatus:
          w.walletType === "injected" ? "Connected" : "Watching",
        signingMode: w.walletType === "injected" ? "wallet" : "none",
        cash: 0,
        realized: 0,
      })),
      markets: document.markets,
    });
    if (
      state.wallets.some(
        (w) =>
          w.walletType === "demo" ||
          !/^0x[0-9a-fA-F]{40}$/.test(w.tradingWalletAddress),
      ) ||
      state.markets.some((m) => m.source !== "polymarket")
    )
      throw Error();
    const { data, error } = await auth.client.rpc("save_workspace", {
      p_document: workspaceDocument(state),
      p_expected_revision: revision,
    });
    if (error)
      return Response.json(
        {
          error:
            error.code === "40001"
              ? "Данные изменились в другой вкладке. Обновите пространство перед повторным сохранением."
              : "Изменения не сохранены в Supabase. Повторите попытку.",
        },
        { status: error.code === "40001" ? 409 : 503, headers },
      );
    return Response.json({ revision: data }, { headers });
  } catch {
    return Response.json(
      { error: "Некорректные данные рабочего пространства." },
      { status: 400, headers },
    );
  }
}
