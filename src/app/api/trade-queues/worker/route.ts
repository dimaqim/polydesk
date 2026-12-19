import { timingSafeEqual } from "node:crypto";
import { runBackgroundQueues } from "@/lib/background-queue-worker";
export const maxDuration = 60;
export const runtime = "nodejs";
export async function POST(request: Request) {
  const token = process.env.QUEUE_WORKER_SECRET;
  const expected = token ? `Bearer ${token}` : "";
  const supplied = request.headers.get("authorization") ?? "";
  const headers = { "Cache-Control": "private, no-store" };
  if (
    !token ||
    supplied.length !== expected.length ||
    !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))
  )
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  try {
    return Response.json(await runBackgroundQueues(), { headers });
  } catch {
    return Response.json(
      { error: "Queue worker temporarily unavailable" },
      { status: 503, headers },
    );
  }
}
