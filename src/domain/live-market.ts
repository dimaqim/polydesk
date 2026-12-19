import type { Market, Outcome } from "./types";

function history(local: Outcome, incoming: Outcome, preferLocal: boolean) {
  return [
    ...new Map(
      (preferLocal
        ? [...incoming.history, ...local.history]
        : [...local.history, ...incoming.history]
      ).map((point) => [point.time, point]),
    ).values(),
  ]
    .sort((a, b) => a.time - b.time)
    .slice(-10000);
}

/** Workspace reads update financial records, never roll a live book back to a saved snapshot. */
export function preserveLiveMarkets(
  local: Market[],
  incoming: Market[],
): Market[] {
  return incoming.map((next) => {
    const previous = local.find(
      (market) => market.id === next.id && market.source === "polymarket",
    );
    if (!previous || next.source !== "polymarket") return next;
    const resolvedLocally =
      previous.status === "Closed" &&
      previous.outcomes.some((o) => o.quoteUpdatedAt !== undefined) &&
      previous.outcomes.every((old) =>
        next.outcomes.some(
          (outcome) => outcome.id === old.id && outcome.tokenId === old.tokenId,
        ),
      );
    const closed = next.status === "Closed" || resolvedLocally;
    return {
      ...next,
      ...(resolvedLocally
        ? { status: "Closed" as const, acceptingOrders: false }
        : {}),
      outcomes: next.outcomes.map((outcome) => {
        const old = previous.outcomes.find(
          (o) =>
            o.id === outcome.id && o.tokenId && o.tokenId === outcome.tokenId,
        );
        if (!old) return outcome;
        const live =
          old.quoteUpdatedAt !== undefined &&
          (outcome.quoteUpdatedAt === undefined ||
            old.quoteUpdatedAt >= outcome.quoteUpdatedAt);
        return {
          ...outcome,
          history: history(old, outcome, live),
          ...(live && (!closed || resolvedLocally)
            ? {
                price: old.price,
                bids: old.bids,
                asks: old.asks,
                quoteUpdatedAt: old.quoteUpdatedAt,
              }
            : {}),
          ...(closed ? { bids: [], asks: [] } : {}),
        };
      }),
    };
  });
}
