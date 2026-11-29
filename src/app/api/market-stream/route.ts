import { authenticatedSupabase } from "@/lib/supabase/server";
import { Agent, WebSocket } from "undici";
import { addressLookup, publicJson } from "@/domain/public-http";
import type { Market } from "@/domain/types";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const dispatcher = new Agent({
  connect: { timeout: 5000, lookup: addressLookup(0) },
});

/** Public quote stream fallback. No trading credentials or wallet signatures pass through it. */
export async function GET(request: Request) {
  const auth = await authenticatedSupabase();
  if (!auth) return new Response(null, { status: 401 });
  const marketId = new URL(request.url).searchParams.get("marketId");
  if (!marketId || marketId.length > 100)
    return new Response(null, { status: 400 });
  const row = await auth.client
    .from("watchlist")
    .select("metadata")
    .eq("market_id", marketId)
    .single();
  if (row.error || !row.data) return new Response(null, { status: 404 });
  const market = row.data.metadata as Market;
  const tokens = market.outcomes
    .map((o) => o.tokenId)
    .filter((id): id is string => !!id && /^\d{1,200}$/.test(id));
  if (market.source !== "polymarket" || !tokens.length || tokens.length > 50)
    return new Response(null, { status: 400 });
  const encoder = new TextEncoder();
  let stop = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lastReceived = Date.now();
      let socketLive = false,
        snapshotBusy = false;
      const socket = new WebSocket(
        "wss://ws-subscriptions-clob.polymarket.com/ws/market",
        { dispatcher },
      );
      const send = (message: string) => {
        if (closed) return;
        if ((controller.desiredSize ?? 0) < -16) {
          stop();
          return;
        }
        controller.enqueue(encoder.encode(message));
      };
      const deadline = setTimeout(() => stop(), 55000);
      const handshake = setTimeout(() => {
        if (!socketLive) socket.close();
      }, 8000);
      async function snapshot() {
        if (closed || socketLive || snapshotBusy) return;
        snapshotBusy = true;
        try {
          const books = await Promise.all(
            tokens.map((token) =>
              publicJson(
                `https://clob.polymarket.com/book?token_id=${encodeURIComponent(token)}`,
              ),
            ),
          );
          if (closed || socketLive) return;
          // Preserve real exchange timestamps and full snapshots. Never synthesize quotes.
          const frames = books.map((book) => ({
            ...(book as Record<string, unknown>),
            event_type: "book",
          }));
          lastReceived = Date.now();
          send('event: transport\ndata: "snapshot"\n\n');
          send(`data: ${JSON.stringify(JSON.stringify(frames))}\n\n`);
        } catch {
          /* Keep the last good book; the browser exposes stale/reconnecting status. */
        } finally {
          snapshotBusy = false;
        }
      }
      const snapshots = setInterval(() => void snapshot(), 1000);
      const heartbeat = setInterval(() => {
        if (Date.now() - lastReceived > 30000) {
          stop();
          return;
        }
        if (socket.readyState === WebSocket.OPEN) socket.send("PING");
        send(": keepalive\n\n");
      }, 10000);
      stop = () => {
        if (closed) return;
        closed = true;
        clearTimeout(deadline);
        clearTimeout(handshake);
        clearInterval(heartbeat);
        clearInterval(snapshots);
        request.signal.removeEventListener("abort", stop);
        socket.onclose = null;
        socket.onerror = null;
        socket.onmessage = null;
        socket.close();
        try {
          controller.close();
        } catch {
          /* The reader may already have cancelled. */
        }
      };
      request.signal.addEventListener("abort", stop, { once: true });
      socket.onopen = () => {
        clearTimeout(handshake);
        socket.send(
          JSON.stringify({
            type: "market",
            assets_ids: tokens,
            custom_feature_enabled: true,
          }),
        );
      };
      socket.onmessage = (event) => {
        lastReceived = Date.now();
        if (typeof event.data !== "string" || event.data === "PONG") return;
        if (event.data.length > 2e6) {
          stop();
          return;
        }
        socketLive = true;
        send('event: transport\ndata: "websocket"\n\n');
        // Encode the original frame as JSON, preserving exact book deltas.
        send(`data: ${JSON.stringify(event.data)}\n\n`);
      };
      socket.onerror = socket.onclose = () => {
        if (closed) return;
        socketLive = false;
        void snapshot();
      };
      send(": connected\n\n");
      void snapshot();
      if (request.signal.aborted) stop();
    },
    cancel() {
      stop();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
