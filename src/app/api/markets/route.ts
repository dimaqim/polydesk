import { loadPublicEvent } from "@/domain/public-market";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const input = new URL(request.url).searchParams.get("url");
  if (!input || input.length > 2048)
    return Response.json(
      { error: "Укажите ссылку на событие Polymarket." },
      { status: 400 },
    );
  try {
    return Response.json(
      await loadPublicEvent(
        input,
        new URL(request.url).searchParams.get("details") !== "0",
        "catalog",
      ),
    );
  } catch (error) {
    console.error("Polymarket market data request failed", error);
    const message =
      error instanceof Error ? error.message : "Не удалось загрузить рынок.";
    const known =
      /Polymarket|ссылк|исходов|рынок/i.test(message) &&
      !/fetch failed|JSON|Invalid|Zod|Expected/i.test(message);
    return Response.json(
      {
        error: known
          ? message
          : "Не удалось получить данные Polymarket. Проверьте подключение к интернету и повторите попытку.",
      },
      { status: known ? 400 : 502 },
    );
  }
}
