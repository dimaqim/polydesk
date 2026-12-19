"use client";
import {
  startMarketFeed,
  type FeedMarket,
  type FeedState,
} from "@/domain/market-feed";
import { eventKey } from "@/domain/market-groups";
import { useWorkspace } from "@/domain/store";
import type { Market } from "@/domain/types";
import { useEffect, useState } from "react";

export function useMarketStream(market: Market, catalog: Market[]) {
  // Match + maps share one stable subscription; selecting a map does not reconnect.
  const key = JSON.stringify(
    catalog
      .filter(
        (m) =>
          m.source === "polymarket" &&
          m.status !== "Closed" &&
          eventKey(m) === eventKey(market),
      )
      .map((m) => ({
        id: m.id,
        tokens: m.outcomes.flatMap((o) => (o.tokenId ? [o.tokenId] : [])),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
  const [state, setState] = useState<FeedState & { key: string }>({
    key: "",
    status: "connecting",
    ready: [],
  });
  useEffect(() => {
    const markets: FeedMarket[] = JSON.parse(key);
    if (!markets.length || !markets.some((m) => m.tokens.length)) return;
    let stop: (() => void) | undefined;
    const restart = () => {
      stop?.();
      stop = undefined;
      if (document.visibilityState !== "visible") return;
      stop = startMarketFeed(
        markets,
        (id, quotes, winner) =>
          useWorkspace.getState().updateQuotes(id, quotes, winner),
        (next) => setState({ ...next, key }),
      );
    };
    restart();
    window.addEventListener("online", restart);
    window.addEventListener("offline", restart);
    document.addEventListener("visibilitychange", restart);
    return () => {
      stop?.();
      window.removeEventListener("online", restart);
      window.removeEventListener("offline", restart);
      document.removeEventListener("visibilitychange", restart);
    };
  }, [key]);
  return {
    ...state,
    status:
      state.key !== key ||
      (state.status === "live" && !state.ready.includes(market.id))
        ? ("connecting" as const)
        : state.status,
  };
}
