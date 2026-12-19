import { z } from "zod";
import { fundingSourceSchema } from "./bridge";
import { tradeDraftSchema } from "./trade-draft";
import type { State } from "./types";
import { assertOrderQuantities, normalizeBudgetBuy } from "./order-quantity";
const num = z.number().finite();
const nonnegative = num.nonnegative();
const id = z.string().min(1).max(200);
const text = z.string().max(2000);
const time = z.iso.datetime({ offset: true });
const price = num.min(0).max(1);
const side = z.enum(["Buy", "Sell"]);
const orderType = z.enum(["Market", "Limit"]);
const fill = z.object({
  id,
  orderId: id,
  walletId: id,
  quantity: nonnegative,
  price,
  fee: nonnegative,
  time,
});
const level = z.object({ price, quantity: nonnegative });
const schema = z.object({
  schemaVersion: z.literal(1),
  hiddenMarkets: z.array(id).max(100).default([]),
  wallets: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(40),
        archived: z.boolean().optional(),
        signerAddress: text,
        tradingWalletAddress: text,
        walletType: z.enum(["demo", "watch", "injected"]),
        connectionStatus: z.enum(["Demo", "Watching", "Connected"]),
        signingMode: z.enum(["simulated", "none", "wallet"]),
        balanceKnown: z.boolean().optional(),
        syncedAt: time.optional(),
        syncError: text.optional(),
        enabled: z.boolean(),
        cash: nonnegative,
        realized: num,
        color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
      }),
    )
    .max(100),
  groups: z.array(z.object({ id, name: text, wallets: z.array(id) })).max(100),
  treasury: nonnegative,
  markets: z
    .array(
      z.object({
        id,
        slug: text,
        source: z.literal("polymarket").optional(),
        version: z.enum(["v1", "v2"]).optional(),
        eventSlug: text.optional(),
        eventTitle: text.optional(),
        sportsMarketType: text.optional(),
        groupTitle: text.optional(),
        line: text.optional(),
        teams: z
          .array(
            z.object({
              name: text,
              abbreviation: text.optional(),
              logo: z.string().url().max(2000).optional(),
            }),
          )
          .max(50)
          .optional(),
        score: text.optional(),
        period: text.optional(),
        fetchedAt: time.optional(),
        starts: time.optional(),
        eventState: z.enum(["Live", "Upcoming", "Ended"]).optional(),
        acceptingOrders: z.boolean().optional(),
        volumeKnown: z.boolean().optional(),
        icon: z.string().url().max(2000).optional(),
        name: text,
        shortName: text,
        category: text,
        symbol: text,
        color: text,
        ends: time,
        status: z.enum(["Open", "Closed"]),
        volume: nonnegative,
        outcomes: z
          .array(
            z.object({
              id,
              name: text,
              tokenId: z
                .string()
                .regex(/^\d{1,100}$/)
                .optional(),
              price,
              initialPrice: price,
              bids: z.array(level).max(100),
              asks: z.array(level).max(100),
              history: z
                .array(z.object({ time: nonnegative, value: price }))
                .max(10000),
            }),
          )
          .min(2)
          .max(50),
      }),
    )
    .max(100),
  orders: z
    .array(
      z.object({
        id,
        batchId: id,
        originalQuantity: nonnegative.optional(),
        walletId: id,
        marketId: id,
        outcomeId: id,
        side,
        type: orderType,
        tif: z.enum(["GTC", "GTD", "FOK", "FAK"]),
        price,
        quantity: nonnegative,
        filled: nonnegative,
        remaining: nonnegative,
        status: z.enum([
          "Filled",
          "Partial",
          "Open",
          "Rejected",
          "Cancelled",
          "Expired",
        ]),
        active: z.boolean(),
        feeBps: nonnegative.max(1000).default(20),
        fee: nonnegative,
        averagePrice: nonnegative,
        created: time,
        expires: time.optional(),
        source: text,
        reason: text.optional(),
        history: z.array(z.object({ time, status: text })),
        fills: z.array(fill),
      }),
    )
    .max(50000),
  positions: z
    .array(
      z.object({
        id,
        walletId: id,
        marketId: id,
        outcomeId: id,
        quantity: nonnegative,
        averageEntry: nonnegative,
        realized: num,
        status: z.enum(["Open", "Closed"]),
        fills: z.array(fill),
      }),
    )
    .max(50000),
  funding: z
    .array(
      z.object({
        id,
        batchId: id,
        walletId: id,
        direction: z.enum(["Deposit", "Withdrawal"]),
        amount: nonnegative,
        fee: nonnegative,
        status: z.enum(["Completed", "Rejected"]),
        reason: text.optional(),
        time,
      }),
    )
    .max(50000),
  rules: z
    .array(
      z.object({
        id,
        name: z.string().min(1).max(100),
        marketId: id,
        outcomeId: id,
        side,
        trigger: z.enum([
          "Price below",
          "Price above",
          "Time reached",
          "PnL above",
          "PnL below",
        ]),
        threshold: num,
        wallets: z.array(id).min(1),
        amount: num.positive(),
        enabled: z.boolean(),
        fired: z.boolean(),
        created: time,
        expires: time.optional(),
        orderType,
        limitPrice: price,
        action: z.enum(["Trade", "Cancel entries"]).optional(),
        sizing: z.enum(["Amount", "Position %"]).optional(),
        maxPrice: price.optional(),
        slippage: nonnegative.max(100).optional(),
        maxSpread: nonnegative,
        minLiquidity: nonnegative,
        history: z.array(z.object({ time, description: text })),
      }),
    )
    .max(1000),
  activity: z
    .array(
      z.object({
        id,
        time,
        type: text,
        walletId: id.optional(),
        marketId: id.optional(),
        description: text,
        status: text,
        amount: num.optional(),
        ref: text.optional(),
      }),
    )
    .max(100000),
  snapshots: z
    .array(z.object({ time: nonnegative, equity: nonnegative, pnl: num }))
    .max(100000),
  selectedWallets: z.array(id),
  settings: z.object({
    hiddenPositions: z.array(id).max(50000).optional(),
    tradeDrafts: z
      .record(z.string().max(200), tradeDraftSchema)
      .refine((value) => Object.keys(value).length <= 101)
      .optional(),
    fundingSource: fundingSourceSchema.optional(),
    defaultAmount: nonnegative,
    defaultOrderType: orderType,
    slippage: nonnegative.max(100),
    feeBps: nonnegative.max(1000),
    maxOrder: num.positive(),
    maxGroup: num.positive(),
    maxWallet: num.positive(),
    maxDeviation: nonnegative.max(100),
    dailyLimit: num.positive(),
    compact: z.boolean(),
    notifications: z.boolean(),
  }),
  processed: z.array(id).max(100000),
});
export function migrate(
  raw: unknown,
  options?: { venueSnapshots?: boolean },
): State {
  const s = schema.parse(raw) as State;
  // Only the server snapshot reader enables compatibility for historical venue records.
  if (options?.venueSnapshots) s.orders = s.orders.map(normalizeBudgetBuy);
  if (new Set(s.wallets.map((w) => w.id)).size !== s.wallets.length)
    throw Error("Duplicate wallet IDs.");
  for (const item of [...s.orders, ...s.positions, ...s.rules]) {
    if (
      !s.markets.some(
        (m) =>
          m.id === item.marketId &&
          m.outcomes.some((o) => o.id === item.outcomeId),
      )
    )
      throw Error("Unknown market or outcome.");
  }
  for (const item of [...s.orders, ...s.positions, ...s.funding])
    if (!s.wallets.some((w) => w.id === item.walletId))
      throw Error("Unknown wallet.");
  for (const w of s.wallets) {
    const reserve = s.orders
      .filter((o) => o.active && o.side === "Buy" && o.walletId === w.id)
      .reduce((n, o) => n + o.remaining * o.price * (1 + o.feeBps / 10000), 0);
    // Venue order status and on-chain cash are asynchronous reads. An unfunded or
    // just-filled live order is not corrupt workspace data; keep strict demo checks.
    if (
      reserve > w.cash + 0.001 &&
      s.orders.some(
        (o) =>
          o.walletId === w.id &&
          o.active &&
          o.side === "Buy" &&
          o.source !== "Polymarket",
      )
    )
      throw Error("Reserved funds exceed wallet balance.");
  }
  if (
    [
      ...s.selectedWallets,
      ...s.groups.flatMap((g) => g.wallets),
      ...s.rules.flatMap((r) => r.wallets),
    ].some((id) => !s.wallets.some((w) => w.id === id))
  )
    throw Error("Unknown wallet selection.");
  for (const o of s.orders) assertOrderQuantities(o);
  return s;
}
export const localPersistenceProvider = {
  load: migrate,
  serialize: (s: State) => JSON.stringify(s, null, 2),
};
