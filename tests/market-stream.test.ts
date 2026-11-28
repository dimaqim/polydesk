import { describe, it, expect } from "vitest";
import { MarketStreamBook } from "../src/domain/market-stream";
const book = (asset_id = "123", timestamp = "1000") => ({
  event_type: "book",
  asset_id,
  timestamp,
  bids: [
    { price: "0.4", size: "5" },
    { price: "0.3", size: "4" },
  ],
  asks: [{ price: "0.6", size: "6" }],
});
describe("public WebSocket order book", () => {
  it("requires a snapshot for every subscribed outcome and ignores unrelated assets", () => {
    const s = new MarketStreamBook(new Set(["123", "456"]));
    expect(s.apply(book("999")).updates).toEqual([]);
    expect(s.apply(book()).updates[0].price).toBe(0.5);
    expect(s.ready).toBe(false);
    s.apply(book("456"));
    expect(s.ready).toBe(true);
  });
  it("applies zero-size deletes, updates sizes and sorts best prices first", () => {
    const s = new MarketStreamBook(new Set(["123"]));
    s.apply(book());
    const result = s.apply({
      event_type: "price_change",
      timestamp: "2000",
      price_changes: [
        { asset_id: "123", price: "0.4", size: "0", side: "BUY" },
        { asset_id: "123", price: "0.3", size: "9", side: "BUY" },
        { asset_id: "123", price: "0.5", size: "7", side: "SELL" },
      ],
    }).updates[0];
    expect(result.bids).toEqual([{ price: 0.3, quantity: 9 }]);
    expect(result.asks.map((l) => l.price)).toEqual([0.5, 0.6]);
    expect(result.price).toBe(0.4);
  });
  it("ignores deltas before a fresh snapshot and out-of-order or invalid changes", () => {
    const s = new MarketStreamBook(new Set(["123"]));
    const delta = {
      event_type: "price_change",
      timestamp: "2000",
      price_changes: [
        { asset_id: "123", price: "0.9", size: "1", side: "BUY" },
      ],
    };
    expect(s.apply(delta).updates).toEqual([]);
    s.apply(book("123", "3000"));
    expect(s.apply(delta).updates).toEqual([]);
    expect(
      s.apply({
        ...delta,
        timestamp: "4000",
        price_changes: [
          { asset_id: "123", price: "NaN", size: "2", side: "BUY" },
        ],
      }).updates,
    ).toEqual([]);
    expect(s.apply(book("123", "2500")).updates).toEqual([]);
  });
  it("retains depth below the displayed first 100 levels so deletions expose the next level", () => {
    const s = new MarketStreamBook(new Set(["123"]));
    const bids = Array.from({ length: 110 }, (_, i) => ({
      price: String((500 - i) / 1000),
      size: "1",
    }));
    s.apply({ ...book(), bids });
    const result = s.apply({
      event_type: "price_change",
      timestamp: "2000",
      price_changes: bids
        .slice(0, 10)
        .map((l) => ({
          asset_id: "123",
          price: l.price,
          size: "0",
          side: "BUY",
        })),
    }).updates[0];
    expect(result.bids).toHaveLength(100);
    expect(result.bids.at(-1)?.price).toBe(0.391);
  });
  it("accepts array snapshots and SDK envelopes, and only resolves a subscribed winning token", () => {
    const s = new MarketStreamBook(new Set(["123", "456"]));
    expect(s.apply([book(), book("456")]).updates).toHaveLength(2);
    expect(
      s.apply({
        topic: "market",
        type: "book",
        payload: {
          ...book(),
          assetId: "123",
          asset_id: undefined,
          timestamp: "3000",
        },
      }).updates,
    ).toHaveLength(1);
    expect(
      s.apply({ event_type: "market_resolved", winning_asset_id: "999" })
        .resolved,
    ).toBeUndefined();
    expect(
      s.apply({ event_type: "market_resolved", winning_asset_id: "123" })
        .resolved,
    ).toBe("123");
  });
});
