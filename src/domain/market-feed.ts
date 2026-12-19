import { MarketStreamBook, type QuoteUpdate } from "./market-stream";
export const MARKET_SOCKET =
  "wss://ws-subscriptions-clob.polymarket.com/ws/market";
export type FeedStatus = "connecting" | "live" | "reconnecting" | "offline";
export type FeedMarket = { id: string; tokens: string[] };
export type FeedState = {
  status: FeedStatus;
  ready: string[];
  updated?: number;
  transport?: "websocket" | "snapshot";
};

/** One public connection per event. Never writes financial records or submits orders. */
export function startMarketFeed(
  markets: FeedMarket[],
  onQuotes: (id: string, updates: QuoteUpdate[], winner?: string) => void,
  onState: (state: FeedState) => void,
) {
  const tokens = new Set(markets.flatMap((m) => m.tokens));
  let stopped = false,
    socket: WebSocket | undefined,
    relay: EventSource | undefined;
  let wsRetry: ReturnType<typeof setTimeout> | undefined,
    relayRetry: ReturnType<typeof setTimeout> | undefined;
  let handshake: ReturnType<typeof setTimeout> | undefined,
    grace: ReturnType<typeof setTimeout> | undefined,
    flush: ReturnType<typeof setTimeout> | undefined;
  let lastHealthy = Date.now(),
    updated: number | undefined,
    directLive = false;
  let transport: FeedState["transport"];
  let relayFailures = 0;
  const ready = new Set<string>(),
    pending = new Map<string, QuoteUpdate>();
  const publish = (status: FeedStatus) =>
    onState({ status, ready: [...ready], updated, transport });
  function receive(raw: string, book: MarketStreamBook, direct: boolean) {
    if (stopped || raw.length > 2e6) return;
    if (raw === "PONG") {
      lastHealthy = Date.now();
      return;
    }
    try {
      const result = book.apply(JSON.parse(raw));
      if (!result.updates.length && !result.resolved) return;
      lastHealthy = Date.now();
      if (!direct) relayFailures = 0;
      if (direct) {
        directLive = true;
        transport = "websocket";
        clearTimeout(handshake);
        clearTimeout(grace);
        relay?.close();
        relay = undefined;
        clearTimeout(relayRetry);
      }
      for (const q of result.updates) {
        const previous = pending.get(q.tokenId);
        if (!previous || previous.time <= q.time) pending.set(q.tokenId, q);
      }
      for (const m of markets) {
        if (book.readyFor(m.tokens)) ready.add(m.id);
        if (result.resolved && m.tokens.includes(result.resolved))
          onQuotes(m.id, [], result.resolved);
      }
      if (pending.size && !flush)
        flush = setTimeout(() => {
          flush = undefined;
          if (stopped) return;
          const batch = [...pending.values()];
          pending.clear();
          for (const m of markets) {
            const quotes = batch.filter((q) => m.tokens.includes(q.tokenId));
            if (quotes.length) onQuotes(m.id, quotes);
          }
          updated = Date.now();
          publish("live");
        }, 40);
    } catch {
      /* Ignore control/error frames; they are not a valid live book. */
    }
  }
  function openRelay() {
    if (stopped || directLive || relay || !navigator.onLine) return;
    const source = new EventSource(
      `/api/market-stream?marketId=${encodeURIComponent(markets[0].id)}&marketIds=${encodeURIComponent(markets.map((m) => m.id).join(","))}`,
    );
    relay = source;
    const book = new MarketStreamBook(tokens);
    source.addEventListener("heartbeat", (event) => {
      if (source !== relay) return;
      try {
        const { upstreamAge } = JSON.parse((event as MessageEvent).data);
        if (
          typeof upstreamAge === "number" &&
          Number.isFinite(upstreamAge) &&
          upstreamAge >= 0
        )
          lastHealthy = Math.max(lastHealthy, Date.now() - upstreamAge);
      } catch {
        /* A live HTTP connection is not proof of a live venue feed. */
      }
    });
    source.addEventListener("transport", (e) => {
      if (source !== relay) return;
      try {
        const value = JSON.parse((e as MessageEvent).data);
        if (value === "snapshot" || value === "websocket") transport = value;
      } catch {}
    });
    source.onmessage = (e) => {
      if (source !== relay || stopped) return;
      try {
        receive(JSON.parse(e.data), book, false);
      } catch {}
    };
    source.onerror = () => {
      if (source !== relay || stopped) return;
      source.close();
      relay = undefined;
      // The host rotates SSE requests. Keep confirmed books visible during handover.
      relayRetry = setTimeout(
        openRelay,
        Math.min(5000, 300 * 2 ** Math.min(relayFailures++, 4)),
      );
    };
  }
  function openSocket() {
    if (stopped || !navigator.onLine) {
      publish("offline");
      return;
    }
    const ws = new WebSocket(MARKET_SOCKET),
      book = new MarketStreamBook(tokens);
    socket = ws;
    directLive = false;
    grace = setTimeout(openRelay, 350); // Warm fallback without the old serial 4s + 12s wait.
    handshake = setTimeout(() => {
      if (!directLive && ws === socket) ws.close();
    }, 3000);
    ws.onopen = () =>
      ws.send(
        JSON.stringify({
          type: "market",
          assets_ids: [...tokens],
          custom_feature_enabled: true,
        }),
      );
    ws.onmessage = (e) => {
      if (ws === socket && typeof e.data === "string")
        receive(e.data, book, true);
    };
    ws.onerror = () => ws.close();
    ws.onclose = () => {
      if (stopped || ws !== socket) return;
      clearTimeout(handshake);
      directLive = false;
      socket = undefined;
      openRelay();
      wsRetry = setTimeout(openSocket, 15000);
    };
  }
  const heartbeat = setInterval(() => {
    if (stopped) return;
    if (socket?.readyState === WebSocket.OPEN) socket.send("PING");
    if (!navigator.onLine) publish("offline");
    else if (Date.now() - lastHealthy > 25000) {
      publish("reconnecting");
      socket?.close();
      relay?.close();
      relay = undefined;
      openRelay();
    }
  }, 10000);
  publish("connecting");
  openSocket();
  return () => {
    stopped = true;
    clearInterval(heartbeat);
    for (const timer of [wsRetry, relayRetry, handshake, grace, flush])
      clearTimeout(timer);
    relay?.close();
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
  };
}
