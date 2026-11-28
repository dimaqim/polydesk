"use client";
import { useEffect, useState } from "react";
import { MarketStreamBook, type QuoteUpdate } from "@/domain/market-stream";
import { useWorkspace } from "@/domain/store";
import type { Market } from "@/domain/types";

export const MARKET_SOCKET =
  "wss://ws-subscriptions-clob.polymarket.com/ws/market";
type FeedState = {
  marketId: string;
  status: "connecting" | "live" | "reconnecting" | "offline";
  updated?: number;
};
export function useMarketStream(market: Market, suspended: boolean) {
  const tokenKey = JSON.stringify(
    market.outcomes.map((o) => o.tokenId).filter(Boolean),
  );
  const [state, setState] = useState<FeedState>({
    marketId: market.id,
    status: "connecting",
  });
  const enabled =
    market.source === "polymarket" && market.status !== "Closed" && !suspended;
  useEffect(() => {
    const tokens: string[] = JSON.parse(tokenKey);
    if (!enabled || !tokens.length) return;
    let stopped = false,
      socket: WebSocket | undefined,
      retries = 0;
    let retry: ReturnType<typeof setTimeout> | undefined,
      heartbeat: ReturnType<typeof setInterval> | undefined;
    let flushTimer: ReturnType<typeof setTimeout> | undefined,
      timeout: ReturnType<typeof setTimeout> | undefined;
    let lastReceived = Date.now(),
      synced = false;
    const pending = new Map<string, QuoteUpdate>();
    let book = new MarketStreamBook(new Set(tokens));
    const status = (value: FeedState["status"]) =>
      setState((s) => ({
        marketId: market.id,
        status: value,
        updated: s.marketId === market.id ? s.updated : undefined,
      }));
    const clearConnection = () => {
      clearInterval(heartbeat);
      clearTimeout(timeout);
      clearTimeout(flushTimer);
      flushTimer = undefined;
      pending.clear();
    };
    const connect = () => {
      if (stopped) return;
      clearConnection();
      clearTimeout(retry);
      if (!navigator.onLine) {
        status("offline");
        return;
      }
      book = new MarketStreamBook(new Set(tokens));
      synced = false;
      status(retries ? "reconnecting" : "connecting");
      const ws = new WebSocket(MARKET_SOCKET);
      socket = ws;
      lastReceived = Date.now();
      timeout = setTimeout(() => ws.close(), 12000);
      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: "market",
            assets_ids: tokens,
            custom_feature_enabled: true,
          }),
        );
        heartbeat = setInterval(() => {
          if (Date.now() - lastReceived > 30000) {
            ws.close();
            return;
          }
          if (ws.readyState === WebSocket.OPEN) ws.send("PING");
        }, 10000);
      };
      ws.onmessage = (event) => {
        if (stopped || ws !== socket) return;
        lastReceived = Date.now();
        if (event.data === "PONG") return;
        if (typeof event.data !== "string" || event.data.length > 2e6) return;
        try {
          const result = book.apply(JSON.parse(event.data));
          if (result.resolved) {
            clearConnection();
            useWorkspace
              .getState()
              .updateQuotes(market.id, [], result.resolved);
            return;
          }
          for (const update of result.updates)
            pending.set(update.tokenId, update);
          if (book.ready) {
            synced = true;
            retries = 0;
            clearTimeout(timeout);
          }
          if (pending.size && !flushTimer)
            flushTimer = setTimeout(() => {
              flushTimer = undefined;
              if (stopped || ws !== socket) return;
              useWorkspace
                .getState()
                .updateQuotes(market.id, [...pending.values()]);
              pending.clear();
              setState({
                marketId: market.id,
                status: synced ? "live" : "connecting",
                updated: Date.now(),
              });
            }, 80);
        } catch {
          /* Ignore malformed or non-market control messages. */
        }
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        if (stopped || ws !== socket) return;
        clearConnection();
        flushTimer = undefined;
        status(navigator.onLine ? "reconnecting" : "offline");
        retry = setTimeout(
          connect,
          Math.min(15000, 1000 * 2 ** Math.min(retries++, 4)),
        );
      };
    };
    const reconnect = () => {
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
      connect();
    };
    const offline = () => {
      status("offline");
      socket?.close();
    };
    const visible = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastReceived > 30000
      )
        reconnect();
    };
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", visible);
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearConnection();
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", visible);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, [enabled, market.id, tokenKey]);
  return state.marketId === market.id
    ? state
    : { marketId: market.id, status: "connecting" as const };
}
