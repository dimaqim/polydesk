import type { Level } from "./types";

export interface QuoteUpdate {
  tokenId: string;
  bids: Level[];
  asks: Level[];
  price?: number;
  time: number;
}
type Book = {
  bids: Map<number, number>;
  asks: Map<number, number>;
  time: number;
};
const record = (x: unknown): Record<string, unknown> =>
  x && typeof x === "object" ? (x as Record<string, unknown>) : {};
const numeric = (x: unknown) =>
  (typeof x === "number" || (typeof x === "string" && x.trim() !== "")) &&
  Number.isFinite(Number(x))
    ? Number(x)
    : undefined;
const priceOf = (x: unknown) => {
  const n = numeric(x);
  return n !== undefined && n >= 0 && n <= 1 ? n : undefined;
};
const ordered = (map: Map<number, number>, bids: boolean): Level[] =>
  [...map]
    .sort((a, b) => (bids ? b[0] - a[0] : a[0] - b[0]))
    .slice(0, 100)
    .map(([price, quantity]) => ({ price, quantity }));
function readLevels(value: unknown) {
  if (!Array.isArray(value) || value.length > 20000) return;
  const result = new Map<number, number>();
  for (const raw of value) {
    const level = record(raw),
      price = priceOf(level.price),
      size = numeric(level.size);
    if (price === undefined || size === undefined || size < 0) return;
    if (size > 0) result.set(price, size);
  }
  return result;
}

/** Full depth stays here; only the first 100 levels are sent to the UI. */
export class MarketStreamBook {
  private books = new Map<string, Book>();
  constructor(private tokens: ReadonlySet<string>) {}
  get ready() {
    return [...this.tokens].every((token) => this.books.has(token));
  }
  readyFor(tokens: readonly string[]) {
    return tokens.length > 0 && tokens.every((token) => this.books.has(token));
  }
  apply(
    input: unknown,
    now = Date.now(),
  ): { updates: QuoteUpdate[]; resolved?: string } {
    const updates = new Map<string, QuoteUpdate>();
    let resolved: string | undefined;
    for (const raw of Array.isArray(input) ? input : [input]) {
      const envelope = record(raw),
        payload = record(envelope.payload);
      const event = envelope.payload ? payload : envelope;
      const kind = envelope.event_type ?? envelope.type;
      const time = numeric(event.timestamp) ?? now;
      // The CLOB wire format is snake_case; accept SDK-style envelopes as well.
      const token = String(event.asset_id ?? event.assetId ?? "");
      if (kind === "market_resolved") {
        const winner = String(
          event.winning_asset_id ?? event.winningAssetId ?? "",
        );
        if (this.tokens.has(winner)) resolved = winner;
        continue;
      }
      const publish = (id: string, book: Book, lastPrice?: number) => {
        const bids = ordered(book.bids, true),
          asks = ordered(book.asks, false);
        const midpoint =
          bids[0] && asks[0] && bids[0].price <= asks[0].price
            ? (bids[0].price + asks[0].price) / 2
            : undefined;
        updates.set(id, {
          tokenId: id,
          bids,
          asks,
          price: midpoint ?? lastPrice,
          time,
        });
      };
      if (kind === "book" && this.tokens.has(token)) {
        const bids = readLevels(event.bids),
          asks = readLevels(event.asks),
          old = this.books.get(token);
        if (!bids || !asks || (old && time < old.time)) continue;
        const book = { bids, asks, time };
        this.books.set(token, book);
        publish(token, book);
      } else if (kind === "price_change") {
        const changes = event.price_changes ?? event.priceChanges;
        if (!Array.isArray(changes)) continue;
        for (const value of changes) {
          const change = record(value),
            id = String(change.asset_id ?? change.assetId ?? ""),
            book = this.books.get(id);
          const price = priceOf(change.price),
            size = numeric(change.size);
          if (
            !this.tokens.has(id) ||
            !book ||
            time < book.time ||
            price === undefined ||
            size === undefined ||
            size < 0 ||
            !["BUY", "SELL"].includes(String(change.side))
          )
            continue;
          const side = change.side === "BUY" ? book.bids : book.asks;
          if (size === 0) side.delete(price);
          else side.set(price, size);
          book.time = time;
          publish(id, book);
        }
      } else if (kind === "last_trade_price" && this.tokens.has(token)) {
        const book = this.books.get(token),
          price = priceOf(event.price);
        if (book && time >= book.time && price !== undefined) {
          book.time = time;
          publish(token, book, price);
        }
      }
    }
    return { updates: [...updates.values()], resolved };
  }
}
