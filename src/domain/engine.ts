import { activePosition } from "./position-management";
import { parseMarketUrl } from "./market-url";
import { levels, round, uid } from "./utils";
import type {
  ActivityEvent,
  FundingRequest,
  Order,
  OrderRequest,
  Position,
  State,
} from "./types";
export const now = () => new Date().toISOString();
export function getOutcome(s: State, marketId: string, outcomeId: string) {
  const m = s.markets.find((m) => m.id === marketId);
  const o = m?.outcomes.find((o) => o.id === outcomeId);
  if (!m || !o) throw Error("Choose a supported demo market and outcome.");
  return { market: m, outcome: o };
}
export function reserved(s: State, walletId: string) {
  return round(
    s.orders
      .filter((o) => o.walletId === walletId && o.active && o.side === "Buy")
      .reduce((a, o) => a + o.remaining * o.price * (1 + o.feeBps / 10000), 0),
  );
}
export function available(s: State, walletId: string) {
  return round(
    Math.max(
      0,
      (s.wallets.find((w) => w.id === walletId)?.cash ?? 0) -
        reserved(s, walletId),
    ),
  );
}
export function positionValue(s: State, p: Position) {
  return round(
    p.quantity * getOutcome(s, p.marketId, p.outcomeId).outcome.price,
  );
}
export function walletStats(s: State, id: string) {
  const positions = s.positions.filter(
    (p) => p.walletId === id && p.status === "Open",
  );
  const exposure = round(
    positions.reduce((a, p) => a + positionValue(s, p), 0),
  );
  const unrealized = round(
    positions.reduce(
      (a, p) => a + positionValue(s, p) - p.quantity * p.averageEntry,
      0,
    ),
  );
  const w = s.wallets.find((w) => w.id === id)!;
  return {
    exposure,
    unrealized,
    pnl: round(unrealized + w.realized),
    equity: round(w.cash + exposure),
    available: available(s, id),
    reserved: reserved(s, id),
    positions: positions.filter((p) => activePosition(s, p)).length,
    orders: s.orders.filter((o) => o.walletId === id && o.active).length,
  };
}
export function portfolio(s: State) {
  const wallets = s.wallets.filter((w) => !w.archived);
  const stats = wallets.map((w) => walletStats(s, w.id));
  return {
    equity: round(stats.reduce((a, w) => a + w.equity, 0)),
    available: round(stats.reduce((a, w) => a + w.available, 0)),
    exposure: round(stats.reduce((a, w) => a + w.exposure, 0)),
    pnl: round(stats.reduce((a, w) => a + w.pnl, 0)),
    realized: round(wallets.reduce((a, w) => a + w.realized, 0)),
    positions: s.positions.filter((p) => activePosition(s, p)).length,
    orders: s.orders.filter((o) => o.active).length,
  };
}
export function log(s: State, event: Omit<ActivityEvent, "id" | "time">) {
  s.activity.unshift({ ...event, id: uid(), time: now() });
}
function snapshot(s: State) {
  const p = portfolio(s);
  s.snapshots.push({ time: Date.now(), equity: p.equity, pnl: p.pnl });
}
export function createWallet(state: State, address: string, name?: string) {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address))
    throw Error("Укажите действительный адрес кошелька.");
  const s = structuredClone(state);
  if (s.wallets.length >= 100) throw Error("В пространстве уже 100 кошельков.");
  const w = {
    id: uid(),
    name: name ?? `Кошелёк ${s.wallets.length + 1}`,
    tradingWalletAddress: address,
    signerAddress: "",
    walletType: "watch" as const,
    connectionStatus: "Watching" as const,
    signingMode: "none" as const,
    enabled: true,
    cash: 0,
    realized: 0,
    color: "#a991d5",
  };
  w.cash = 0;
  w.realized = 0;
  w.name = name?.trim() || w.name;
  s.wallets.push(w);
  s.groups.find((g) => g.id === "all")?.wallets.push(w.id);
  log(s, {
    type: "Wallet Added",
    walletId: w.id,
    description: `${w.name} добавлен`,
    status: "Completed",
  });
  return s;
}
export function findMarket(url: string, s: State) {
  const { eventSlug, marketSlug } = parseMarketUrl(url);
  const slug = marketSlug ?? eventSlug;
  const m = s.markets.find((m) => m.slug === slug);
  if (!m) throw Error("Откройте рынок по ссылке Polymarket.");
  return m;
}
function checkRequest(s: State, r: OrderRequest) {
  if (!r.allocations.length) throw Error("Select at least one wallet.");
  if (
    new Set(r.allocations.map((a) => a.walletId)).size !== r.allocations.length
  )
    throw Error("Each wallet can appear once.");
  if (r.allocations.some((a) => !Number.isFinite(a.amount) || a.amount <= 0))
    throw Error("Allocation must be greater than zero.");
  if (
    !Number.isFinite(r.limitPrice) ||
    r.limitPrice < 0.01 ||
    r.limitPrice > 0.99 ||
    !Number.isFinite(r.maxPrice) ||
    r.maxPrice < 0.01 ||
    r.maxPrice > 0.99 ||
    !Number.isFinite(r.slippage) ||
    r.slippage < 0 ||
    r.slippage > 100
  )
    throw Error(
      "Prices must be between 1¢ and 99¢; slippage must be between 0% and 100%.",
    );
  if (r.type === "Market" && !["FOK", "FAK"].includes(r.tif))
    throw Error("Market orders support FOK or FAK.");
  if (r.type === "Limit" && !["GTC", "GTD"].includes(r.tif))
    throw Error("Limit orders support GTC or GTD.");
  if (
    r.tif === "GTD" &&
    (!r.expires ||
      !Number.isFinite(Date.parse(r.expires)) ||
      Date.parse(r.expires) <= Date.now())
  )
    throw Error("Set an expiration in the future.");
  getOutcome(s, r.marketId, r.outcomeId);
}
function fillOrder(
  s: State,
  o: Order,
  budget: number,
  maxPrice: number,
  slippage: number,
) {
  const { outcome, market } = getOutcome(s, o.marketId, o.outcomeId);
  const w = s.wallets.find((w) => w.id === o.walletId);
  const feeRate = o.feeBps / 10000;
  const pos = s.positions.find(
    (p) =>
      p.walletId === o.walletId &&
      p.marketId === o.marketId &&
      p.outcomeId === o.outcomeId &&
      p.status === "Open",
  );
  const reservedShares = s.orders
    .filter(
      (x) =>
        x.id !== o.id &&
        x.active &&
        x.side === "Sell" &&
        x.walletId === o.walletId &&
        x.marketId === o.marketId &&
        x.outcomeId === o.outcomeId,
    )
    .reduce((n, x) => n + x.remaining, 0);
  const reject = (reason: string) => {
    o.status = "Rejected";
    o.reason = reason;
    o.active = false;
  };
  if (!w || !w.enabled) {
    reject("Wallet is disabled or unavailable.");
    return;
  }
  if (
    market.status !== "Open" ||
    (market.source !== "polymarket" && Date.parse(market.ends) <= Date.now())
  ) {
    reject("Market is closed.");
    return;
  }
  if (market.acceptingOrders === false) {
    reject("Приём заявок на этом рынке приостановлен Polymarket.");
    return;
  }
  if (o.side === "Buy" && available(s, w.id) + 1e-4 < budget) {
    reject("Insufficient available funds.");
    return;
  }
  if (
    o.side === "Sell" &&
    (!pos || pos.quantity - reservedShares + 1e-4 < o.remaining)
  ) {
    reject("Insufficient unreserved shares.");
    return;
  }
  const book = o.side === "Buy" ? outcome.asks : outcome.bids;
  const best = book[0]?.price ?? outcome.price;
  const boundary =
    o.type === "Limit"
      ? o.price
      : o.side === "Buy"
        ? Math.min(
            maxPrice,
            best * (1 + slippage / 100),
            outcome.price * (1 + s.settings.maxDeviation / 100),
          )
        : Math.max(
            maxPrice,
            best * (1 - slippage / 100),
            outcome.price * (1 - s.settings.maxDeviation / 100),
          );
  const executable = book.filter((l) =>
    o.side === "Buy" ? l.price <= boundary + 1e-8 : l.price >= boundary - 1e-8,
  );
  let left = o.remaining;
  let money = budget;
  const planned: { price: number; quantity: number }[] = [];
  for (const l of executable) {
    const qty = round(
      Math.min(
        left,
        l.quantity,
        o.side === "Buy" ? money / (l.price * (1 + feeRate)) : left,
      ),
    );
    if (qty <= 0) continue;
    planned.push({ price: l.price, quantity: qty });
    left = round(left - qty);
    money = round(money - qty * l.price * (1 + feeRate));
  }
  if (
    o.tif === "FOK" &&
    (o.type === "Market" && o.side === "Buy" ? money > 0.0001 : left > 0.0001)
  ) {
    reject("FOK: insufficient liquidity within price and budget limits.");
    return;
  }
  let cost = o.averagePrice * o.filled;
  for (const plan of planned) {
    const level = book.find((l) => l.price === plan.price)!;
    level.quantity = round(level.quantity - plan.quantity);
    const fee = round(plan.quantity * plan.price * feeRate);
    const fill = {
      id: uid(),
      orderId: o.id,
      walletId: w.id,
      quantity: plan.quantity,
      price: plan.price,
      fee,
      time: now(),
    };
    o.fills.push(fill);
    o.fee = round(o.fee + fee);
    cost += plan.quantity * plan.price;
    if (o.side === "Buy") {
      w.cash = round(w.cash - plan.quantity * plan.price - fee);
      let p = s.positions.find(
        (p) =>
          p.walletId === w.id &&
          p.marketId === o.marketId &&
          p.outcomeId === o.outcomeId &&
          p.status === "Open",
      );
      if (!p) {
        p = {
          id: uid(),
          walletId: w.id,
          marketId: o.marketId,
          outcomeId: o.outcomeId,
          quantity: 0,
          averageEntry: 0,
          realized: 0,
          status: "Open",
          fills: [],
        };
        s.positions.push(p);
        log(s, {
          type: "Position Opened",
          walletId: w.id,
          marketId: o.marketId,
          description: `Opened ${outcome.name} position`,
          status: "Completed",
          ref: p.id,
        });
      }
      p.averageEntry = round(
        (p.quantity * p.averageEntry + plan.quantity * plan.price + fee) /
          (p.quantity + plan.quantity),
      );
      p.quantity = round(p.quantity + plan.quantity);
      p.fills.push(fill);
    } else if (pos) {
      w.cash = round(w.cash + plan.quantity * plan.price - fee);
      const pnl = round(plan.quantity * (plan.price - pos.averageEntry) - fee);
      w.realized = round(w.realized + pnl);
      pos.realized = round(pos.realized + pnl);
      pos.quantity = round(pos.quantity - plan.quantity);
      pos.fills.push(fill);
      if (pos.quantity <= 0.0001) {
        pos.quantity = 0;
        pos.status = "Closed";
        log(s, {
          type: "Position Closed",
          walletId: w.id,
          marketId: o.marketId,
          description: `Closed ${outcome.name} position`,
          status: "Completed",
          ref: pos.id,
        });
      }
    }
  }
  const added = round(o.remaining - left);
  o.filled = round(o.filled + added);
  o.remaining = left;
  o.averagePrice = o.filled ? round(cost / o.filled) : 0;
  if (
    o.type === "Market" &&
    o.side === "Buy" &&
    money <= 0.0001 &&
    o.filled > 0
  ) {
    o.quantity = o.filled;
    o.remaining = 0;
  }
  o.active = o.remaining > 0.0001 && ["GTC", "GTD"].includes(o.tif);
  o.status =
    o.remaining <= 0.0001
      ? "Filled"
      : o.filled > 0
        ? "Partial"
        : o.active
          ? "Open"
          : "Cancelled";
  if (!o.active && o.remaining > 0) o.reason = "Unfilled remainder cancelled.";
  if (o.side === "Buy")
    outcome.asks = book.filter((l) => l.quantity > 0.000001);
  else outcome.bids = book.filter((l) => l.quantity > 0.000001);
}
export function execute(state: State, r: OrderRequest): State {
  if (state.processed.includes(r.id)) return state;
  checkRequest(state, r);
  const s = structuredClone(state);
  s.processed.push(r.id);
  const { outcome } = getOutcome(s, r.marketId, r.outcomeId);
  const fee = 1 + s.settings.feeBps / 10000;
  const total = r.allocations.reduce(
    (a, x) => a + (r.side === "Buy" ? x.amount : x.amount * outcome.price),
    0,
  );
  const daily = s.orders
    .filter(
      (o) => o.side === "Buy" && o.created.slice(0, 10) === now().slice(0, 10),
    )
    .reduce((n, o) => n + o.filled * o.averagePrice + o.fee, 0);
  const groupRisk =
    r.side === "Buy" &&
    (total > s.settings.maxGroup ||
      portfolio(s).exposure +
        s.wallets.reduce((n, w) => n + reserved(s, w.id), 0) +
        total >
        s.settings.maxGroup ||
      daily + total > s.settings.dailyLimit);
  for (const a of r.allocations) {
    const price =
      r.type === "Limit"
        ? r.limitPrice
        : r.side === "Buy"
          ? (outcome.asks[0]?.price ?? outcome.price)
          : (outcome.bids[0]?.price ?? outcome.price);
    const quantity = round(
      r.side === "Buy" ? a.amount / (price * fee) : a.amount,
    );
    const o: Order = {
      id: uid(),
      batchId: r.id,
      walletId: a.walletId,
      marketId: r.marketId,
      outcomeId: r.outcomeId,
      side: r.side,
      type: r.type,
      tif: r.tif,
      price,
      quantity,
      filled: 0,
      remaining: quantity,
      status: "Open",
      active: false,
      fee: 0,
      averagePrice: 0,
      created: now(),
      expires: r.expires,
      source: r.source ?? "Manual",
      feeBps: s.settings.feeBps,
      fills: [],
      history: [],
    };
    const value = r.side === "Buy" ? a.amount : a.amount * outcome.price;
    const walletExposure = s.wallets.some((w) => w.id === a.walletId)
      ? walletStats(s, a.walletId).exposure
      : 0;
    if (quantity <= 0 || (r.side === "Buy" && a.amount < 0.01)) {
      o.status = "Rejected";
      o.reason =
        r.side === "Buy"
          ? "Minimum demo buy is $0.01."
          : "Quantity is below six-decimal share precision.";
    } else if (
      groupRisk ||
      value > s.settings.maxOrder ||
      (r.side === "Buy" &&
        walletExposure + reserved(s, a.walletId) + value >
          s.settings.maxWallet) ||
      ((r.side === "Buy" ? price - outcome.price : outcome.price - price) /
        outcome.price) *
        100 >
        s.settings.maxDeviation
    ) {
      o.status = "Rejected";
      o.reason = "Risk limit exceeded. Review your risk controls in Settings.";
    } else fillOrder(s, o, a.amount, r.maxPrice, r.slippage);
    o.history.push({ time: now(), status: o.status });
    s.orders.unshift(o);
    log(s, {
      type:
        o.status === "Rejected"
          ? "Operation Rejected"
          : o.status === "Filled"
            ? "Order Filled"
            : o.status === "Partial"
              ? "Order Partially Filled"
              : "Order Created",
      walletId: o.walletId,
      marketId: o.marketId,
      description: `${o.side} ${outcome.name} · ${o.status}${o.reason ? ` · ${o.reason}` : ""}`,
      status: o.status,
      amount: round(o.filled * o.averagePrice),
      ref: o.id,
    });
  }
  snapshot(s);
  return s;
}
export function cancelOrders(state: State, ids: string[]) {
  const s = structuredClone(state);
  for (const o of s.orders.filter((o) => ids.includes(o.id) && o.active)) {
    o.active = false;
    o.status = "Cancelled";
    o.history.push({ time: now(), status: "Cancelled" });
    log(s, {
      type: "Order Cancelled",
      walletId: o.walletId,
      marketId: o.marketId,
      description: "Unfilled remainder cancelled; reserved funds released",
      status: "Cancelled",
      ref: o.id,
    });
  }
  return s;
}
export function transfer(state: State, r: FundingRequest) {
  if (state.processed.includes(r.id)) return state;
  if (
    !r.allocations.length ||
    new Set(r.allocations.map((a) => a.walletId)).size !==
      r.allocations.length ||
    r.allocations.some(
      (a) =>
        !Number.isFinite(a.amount) ||
        round(a.amount) <= 0 ||
        !state.wallets.some((w) => w.id === a.walletId),
    )
  )
    throw Error("Choose recipients and positive transfer amounts.");
  const s = structuredClone(state);
  s.processed.push(r.id);
  for (const input of r.allocations) {
    const a = { ...input, amount: round(input.amount) };
    const w = s.wallets.find((w) => w.id === a.walletId)!;
    const balance = r.direction === "Deposit" ? s.treasury : available(s, w.id);
    const reason =
      balance + 1e-8 < a.amount ? "Insufficient available funds" : undefined;
    const op = {
      id: uid(),
      batchId: r.id,
      walletId: w.id,
      direction: r.direction,
      amount: round(a.amount),
      fee: 0,
      status: reason ? ("Rejected" as const) : ("Completed" as const),
      reason,
      time: now(),
    };
    if (!reason) {
      const sign = r.direction === "Deposit" ? 1 : -1;
      w.cash = round(w.cash + sign * a.amount);
      s.treasury = round(s.treasury - sign * a.amount);
    }
    s.funding.unshift(op);
    log(s, {
      type: reason ? "Operation Rejected" : `${r.direction} Completed`,
      walletId: w.id,
      description:
        reason ??
        `${r.direction === "Deposit" ? "Treasury → " + w.name : w.name + " → Treasury"} · USDC / Polygon demo`,
      status: op.status,
      amount: a.amount,
      ref: op.id,
    });
  }
  snapshot(s);
  return s;
}
export function simulate(
  state: State,
  marketId: string,
  outcomeId: string,
  price: number,
) {
  if (!Number.isFinite(price) || price < 0.01 || price > 0.99)
    throw Error("Price must be between 1¢ and 99¢.");
  let s = structuredClone(state);
  const { market, outcome } = getOutcome(s, marketId, outcomeId);
  const delta = price - outcome.price;
  outcome.price = round(price);
  outcome.bids = levels(price, "bids");
  outcome.asks = levels(price, "asks");
  outcome.history.push({ time: Date.now(), value: price });
  const others = market.outcomes.filter((o) => o.id !== outcomeId);
  const otherTotal = others.reduce((n, o) => n + o.price, 0);
  for (const o of others) {
    o.price = round((o.price / otherTotal) * (1 - price));
    o.bids = levels(o.price, "bids");
    o.asks = levels(o.price, "asks");
    o.history.push({ time: Date.now(), value: o.price });
  }
  log(s, {
    type: "Market Updated",
    marketId,
    description: `${outcome.name} moved ${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(1)}¢ to ${(price * 100).toFixed(1)}¢`,
    status: "Completed",
  });
  for (const o of s.orders.filter((o) => o.active)) {
    if (o.expires && Date.parse(o.expires) <= Date.now()) {
      o.active = false;
      o.status = "Expired";
      o.history.push({ time: now(), status: "Expired" });
      log(s, {
        type: "Order Expired",
        walletId: o.walletId,
        description: "Order expired; reservations released",
        status: "Expired",
        ref: o.id,
      });
      continue;
    }
    if (o.marketId !== marketId) continue;
    o.active = false;
    const before = o.filled;
    fillOrder(
      s,
      o,
      o.side === "Buy"
        ? o.remaining * o.price * (1 + o.feeBps / 10000)
        : o.remaining,
      o.price,
      0,
    );
    o.history.push({ time: now(), status: o.status });
    if (o.filled > before)
      log(s, {
        type: "Order Filled",
        walletId: o.walletId,
        marketId,
        description: `Pending limit order ${o.status.toLowerCase()}`,
        status: o.status,
        amount: (o.filled - before) * o.averagePrice,
        ref: o.id,
      });
  }
  for (const rule of [...s.rules]) {
    if (!rule.enabled || rule.fired || rule.marketId !== marketId) continue;
    const current = getOutcome(s, rule.marketId, rule.outcomeId).outcome;
    const pnl = s.positions
      .filter(
        (p) =>
          p.marketId === rule.marketId &&
          p.outcomeId === rule.outcomeId &&
          rule.wallets.includes(p.walletId),
      )
      .reduce(
        (n, p) => n + positionValue(s, p) - p.quantity * p.averageEntry,
        0,
      );
    const hit =
      rule.trigger === "Price below"
        ? current.price <= rule.threshold
        : rule.trigger === "Price above"
          ? current.price >= rule.threshold
          : rule.trigger === "PnL above"
            ? pnl >= rule.threshold
            : rule.trigger === "PnL below"
              ? pnl <= rule.threshold
              : Date.now() >= rule.threshold;
    const expired = rule.expires && Date.parse(rule.expires) <= Date.now();
    if (expired) {
      rule.enabled = false;
      rule.history.push({ time: now(), description: "Expired" });
      continue;
    }
    const spread =
      (current.asks[0]?.price ?? 1) - (current.bids[0]?.price ?? 0);
    const liquidity = current.asks.reduce(
      (n, l) => n + l.quantity * l.price,
      0,
    );
    if (!hit || spread > rule.maxSpread + 1e-6 || liquidity < rule.minLiquidity)
      continue;
    rule.fired = true;
    rule.enabled = false;
    rule.history.push({
      time: now(),
      description: "Triggered once; submitted demo order batch",
    });
    log(s, {
      type: "Automation Triggered",
      marketId,
      description: rule.name,
      status: "Triggered",
      ref: rule.id,
    });
    if (rule.action === "Cancel entries") {
      s = cancelOrders(
        s,
        s.orders
          .filter(
            (o) =>
              o.active &&
              o.side === "Buy" &&
              o.marketId === rule.marketId &&
              o.outcomeId === rule.outcomeId &&
              rule.wallets.includes(o.walletId),
          )
          .map((o) => o.id),
      );
      continue;
    }
    s = execute(s, {
      id: `rule-${rule.id}`,
      marketId: rule.marketId,
      outcomeId: rule.outcomeId,
      side: rule.side,
      type: rule.orderType,
      tif: rule.orderType === "Limit" ? "GTC" : "FAK",
      limitPrice: rule.limitPrice,
      maxPrice: rule.maxPrice ?? (rule.side === "Buy" ? 0.99 : 0.01),
      slippage: rule.slippage ?? 100,
      allocations: rule.wallets.map((walletId) => ({
        walletId,
        amount:
          rule.side === "Sell" && rule.sizing === "Position %"
            ? Math.max(
                0.000001,
                (s.positions
                  .filter(
                    (p) =>
                      p.status === "Open" &&
                      p.walletId === walletId &&
                      p.marketId === rule.marketId &&
                      p.outcomeId === rule.outcomeId,
                  )
                  .reduce((n, p) => n + p.quantity, 0) *
                  rule.amount) /
                  100,
              )
            : rule.amount,
      })),
      source: `Automation: ${rule.name}`,
    });
  }
  snapshot(s);
  return s;
}
