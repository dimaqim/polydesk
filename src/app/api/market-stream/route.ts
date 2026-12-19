import { MarketStreamBook } from "@/domain/market-stream";
import { addressLookup, publicJson } from "@/domain/public-http";
import type { Market } from "@/domain/types";
import { authenticatedSupabase } from "@/lib/supabase/server";
import { Agent, WebSocket } from "undici";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const dispatchers = Array.from(
  { length: 4 },
  (_, attempt) =>
    new Agent({ connect: { timeout: 2500, lookup: addressLookup(attempt) } }),
);

/** Public quote stream fallback. No trading credentials or wallet signatures pass through it. */
export async function GET(request: Request) {
  const auth = await authenticatedSupabase();
  if (!auth) return new Response(null, { status: 401 });
  const params = new URL(request.url).searchParams;
  const ids = [
    ...new Set(
      (params.get("marketIds") ?? params.get("marketId") ?? "").split(","),
    ),
  ];
  if (
    !ids.length ||
    ids.length > 50 ||
    ids.some((id) => !id || id.length > 100)
  )
    return new Response(null, { status: 400 });
  const rows = await auth.client
    .from("watchlist")
    .select("metadata")
    .in("market_id", ids);
  if (rows.error || !rows.data || rows.data.length !== ids.length)
    return new Response(null, { status: 404 });
  const markets = rows.data.map((row) => row.metadata as Market);
  const tokens = [
    ...new Set(
      markets.flatMap((m) =>
        m.outcomes.flatMap((o) =>
          o.tokenId && /^\d{1,200}$/.test(o.tokenId) ? [o.tokenId] : [],
        ),
      ),
    ),
  ];
  if (
    markets.some((m) => m.source !== "polymarket") ||
    !tokens.length ||
    tokens.length > 100
  )
    return new Response(null, { status: 400 });
  const encoder = new TextEncoder();
  let stop = () => {};
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let lastReceived = Date.now();
      let lastUpstream: number | undefined;
      let socketLive = false,
        snapshotBusy = false;
      const book = new MarketStreamBook(new Set(tokens));
      let socket: WebSocket;
      let attempt = 0;
      let reconnect: ReturnType<typeof setTimeout> | undefined;
      let handshake: ReturnType<typeof setTimeout> | undefined;
      const send = (message: string) => {
        if (closed) return;
        if ((controller.desiredSize ?? 0) < -16) {
          stop();
          return;
        }
        controller.enqueue(encoder.encode(message));
      };
      const deadline = setTimeout(() => stop(), 55000);
      async function snapshot() {
        if (closed || socketLive || snapshotBusy) return;
        snapshotBusy = true;
        try {
          const books = await Promise.allSettled(
            tokens.map((token) =>
              publicJson(
                `https://clob.polymarket.com/book?token_id=${encodeURIComponent(token)}`,
              ),
            ),
          );
          if (closed || socketLive) return;
          // Preserve real exchange timestamps and full snapshots. Never synthesize quotes.
          const frames = books.flatMap((result) =>
            result.status === "fulfilled"
              ? [
                  {
                    ...(result.value as Record<string, unknown>),
                    event_type: "book",
                  },
                ]
              : [],
          );
          if (!frames.length || !book.apply(frames).updates.length) return;
          lastReceived = Date.now();
          lastUpstream = lastReceived;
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
        send(
          `event: heartbeat\ndata: ${JSON.stringify({ upstreamAge: lastUpstream === undefined ? null : Date.now() - lastUpstream })}\n\n`,
        );
      }, 10000);
      stop = () => {
        if (closed) return;
        closed = true;
        clearTimeout(deadline);
        clearTimeout(handshake);
        clearTimeout(reconnect);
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
      function connectSocket() {
        if (closed) return;
        const ws = new WebSocket(
          "wss://ws-subscriptions-clob.polymarket.com/ws/market",
          { dispatcher: dispatchers[attempt++ % dispatchers.length] },
        );
        socket = ws;
        handshake = setTimeout(() => {
          if (ws === socket && !socketLive) ws.close();
        }, 5000);
        ws.onopen = () => {
          if (closed || ws !== socket) return;
          clearTimeout(handshake);
          ws.send(
            JSON.stringify({
              type: "market",
              assets_ids: tokens,
              custom_feature_enabled: true,
            }),
          );
        };
        ws.onmessage = (event) => {
          if (closed || ws !== socket || typeof event.data !== "string") return;
          if (event.data === "PONG") {
            lastReceived = Date.now();
            lastUpstream = lastReceived;
            return;
          }
          if (event.data.length > 2e6) {
            stop();
            return;
          }
          try {
            const parsed = book.apply(JSON.parse(event.data));
            if (!parsed.updates.length && !parsed.resolved) return;
            socketLive = book.ready;
            lastReceived = Date.now();
            lastUpstream = lastReceived;
          } catch {
            return;
          }
          send('event: transport\ndata: "websocket"\n\n');
          // Encode the original frame as JSON, preserving exact book deltas.
          send(`data: ${JSON.stringify(event.data)}\n\n`);
        };
        const disconnected = () => {
          if (closed || ws !== socket) return;
          clearTimeout(handshake);
          socketLive = false;
          void snapshot();
          if (!reconnect)
            reconnect = setTimeout(() => {
              reconnect = undefined;
              connectSocket();
            }, 1500);
        };
        ws.onerror = () => {
          ws.close();
          disconnected();
        };
        ws.onclose = disconnected;
      }
      connectSocket();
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
