import type {
  Market,
  Order,
  Outcome,
  State,
  Wallet,
} from "../../src/domain/types";
import { round, levels } from "../../src/domain/utils";
export { uid, levels } from "../../src/domain/utils";
export const demoNow = Date.UTC(2026, 10, 28, 12);
function outcome(id: string, name: string, price: number): Outcome {
  return {
    id,
    name,
    price,
    initialPrice: price,
    bids: levels(price, "bids"),
    asks: levels(price, "asks"),
    history: Array.from({ length: 49 }, (_, i) => ({
      time: demoNow - (48 - i) * 3600e3,
      value: round(
        Math.max(
          0.02,
          Math.min(
            0.98,
            price -
              0.07 +
              (i / 48) * 0.07 +
              Math.sin(i * 0.7) * 0.016 +
              Math.cos(i * 0.31) * 0.009,
          ),
        ),
      ),
    })),
  };
}
export function demoWallet(i: number): Wallet {
  const n = i + 1;
  const hex = n.toString(16).padStart(4, "0");
  return {
    id: `w${n}`,
    name: `PM-${String(n).padStart(2, "0")}`,
    signerAddress: `0xDe00000000000000000000000000000000${hex}01`,
    tradingWalletAddress: `0xDe00000000000000000000000000000000${hex}02`,
    walletType: "demo",
    connectionStatus: "Demo",
    signingMode: "simulated",
    enabled: true,
    cash: [8420.5, 6185.75, 4920.25, 3890.5, 2250][i] ?? 0,
    realized: [462.2, 318.5, -84.25, 195.4, 72.8][i] ?? 0,
    color: ["#b8a0df", "#77a8dd", "#e0b270", "#75b7a3", "#d293ac"][i % 5],
  };
}
export function seed(): State {
  const markets: Market[] = [
    {
      id: "btc",
      slug: "bitcoin-above-100k-december-2026",
      name: "Will Bitcoin be above $100,000 on December 31?",
      shortName: "Bitcoin above $100k",
      category: "Crypto",
      symbol: "₿",
      color: "#d59a48",
      ends: "2026-12-31T23:59:00Z",
      status: "Open",
      volume: 4820350,
      outcomes: [outcome("yes", "Yes", 0.64), outcome("no", "No", 0.36)],
    },
    {
      id: "fed",
      slug: "fed-rate-decision-december-2026",
      name: "What will the Fed decide in December?",
      shortName: "December Fed decision",
      category: "Economics",
      symbol: "F",
      color: "#8c9dc2",
      ends: "2026-12-16T19:00:00Z",
      status: "Open",
      volume: 2185430,
      outcomes: [
        outcome("hold", "No change", 0.54),
        outcome("cut25", "25 bps cut", 0.38),
        outcome("cut50", "50 bps cut", 0.08),
      ],
    },
    {
      id: "football",
      slug: "arsenal-chelsea-demo",
      name: "Arsenal vs. Chelsea",
      shortName: "Arsenal vs. Chelsea",
      category: "Sports",
      symbol: "A",
      color: "#b96b79",
      ends: "2026-12-05T19:00:00Z",
      status: "Open",
      volume: 936210,
      outcomes: [
        outcome("arsenal", "Arsenal", 0.48),
        outcome("draw", "Draw", 0.27),
        outcome("chelsea", "Chelsea", 0.25),
      ],
    },
    {
      id: "basketball",
      slug: "lakers-celtics-demo",
      name: "Lakers vs. Celtics",
      shortName: "Lakers vs. Celtics",
      category: "Sports",
      symbol: "L",
      color: "#ae91ce",
      ends: "2026-12-02T03:00:00Z",
      status: "Open",
      volume: 728430,
      outcomes: [
        outcome("lakers", "Lakers", 0.44),
        outcome("celtics", "Celtics", 0.56),
      ],
    },
    {
      id: "weather",
      slug: "nyc-snow-december-2026",
      name: "Will New York see snow in December?",
      shortName: "New York snowfall",
      category: "Weather",
      symbol: "N",
      color: "#80b4c7",
      ends: "2026-12-31T23:59:00Z",
      status: "Open",
      volume: 184650,
      outcomes: [outcome("yes", "Yes", 0.72), outcome("no", "No", 0.28)],
    },
    {
      id: "space",
      slug: "starship-orbital-flight-2026",
      name: "Will Starship complete an orbital flight in 2026?",
      shortName: "Starship orbital flight",
      category: "Science",
      symbol: "S",
      color: "#84a99a",
      ends: "2026-12-31T23:59:00Z",
      status: "Open",
      volume: 1498260,
      outcomes: [outcome("yes", "Yes", 0.81), outcome("no", "No", 0.19)],
    },
  ];
  const entries: [string, string, string, number, number][] = [
    ["w1", "btc", "yes", 4200, 0.51],
    ["w2", "fed", "hold", 3200, 0.48],
    ["w3", "football", "arsenal", 2200, 0.52],
    ["w4", "btc", "yes", 1800, 0.56],
    ["w5", "space", "yes", 1200, 0.65],
    ["w1", "weather", "yes", 900, 0.62],
    ["w2", "basketball", "celtics", 1400, 0.49],
    ["w3", "fed", "cut25", 1600, 0.42],
  ];
  const state: State = {
    schemaVersion: 1,
    hiddenMarkets: [],
    wallets: Array.from({ length: 5 }, (_, i) => demoWallet(i)),
    groups: [
      {
        id: "all",
        name: "All wallets",
        wallets: ["w1", "w2", "w3", "w4", "w5"],
      },
      { id: "core", name: "Core", wallets: ["w1", "w2", "w3"] },
    ],
    treasury: 12500,
    markets,
    orders: [],
    positions: entries.map(
      ([walletId, marketId, outcomeId, quantity, averageEntry], i) => ({
        id: `p${i}`,
        walletId,
        marketId,
        outcomeId,
        quantity,
        averageEntry,
        realized: 0,
        status: "Open",
        fills: [
          {
            id: `seed-fill-${i}`,
            orderId: `seed-order-${i}`,
            walletId,
            quantity,
            price: averageEntry,
            fee: 0,
            time: new Date(demoNow - i * 864e5).toISOString(),
          },
        ],
      }),
    ),
    funding: [],
    rules: [],
    activity: [],
    snapshots: [],
    selectedWallets: ["w1", "w2", "w3", "w4", "w5"],
    settings: {
      defaultAmount: 100,
      defaultOrderType: "Market",
      slippage: 2,
      feeBps: 20,
      maxOrder: 10000,
      maxGroup: 50000,
      maxWallet: 20000,
      maxDeviation: 20,
      dailyLimit: 50000,
      compact: false,
      notifications: true,
    },
    processed: [],
  };
  const resting: [string, string, string, number, number][] = [
    ["w1", "btc", "yes", 0.57, 200],
    ["w2", "fed", "cut25", 0.31, 300],
    ["w4", "weather", "no", 0.24, 400],
  ];
  state.orders = resting.map(
    ([walletId, marketId, outcomeId, price, quantity], i): Order => ({
      id: `demo-limit-${i}`,
      batchId: "demo-resting-batch",
      walletId,
      marketId,
      outcomeId,
      side: "Buy",
      type: "Limit",
      tif: "GTC",
      price,
      quantity,
      filled: 0,
      remaining: quantity,
      status: "Open",
      active: true,
      feeBps: 20,
      fee: 0,
      averagePrice: 0,
      created: new Date(demoNow - (i + 1) * 3600e3).toISOString(),
      source: "Seed",
      fills: [],
      history: [
        {
          time: new Date(demoNow - (i + 1) * 3600e3).toISOString(),
          status: "Open",
        },
      ],
    }),
  );
  state.orders.push(
    ...state.positions.map((p): Order => ({
      id: p.fills[0].orderId,
      batchId: "demo-holdings",
      walletId: p.walletId,
      marketId: p.marketId,
      outcomeId: p.outcomeId,
      side: "Buy",
      type: "Market",
      tif: "FAK",
      price: p.averageEntry,
      quantity: p.quantity,
      filled: p.quantity,
      remaining: 0,
      status: "Filled",
      active: false,
      feeBps: 0,
      fee: 0,
      averagePrice: p.averageEntry,
      created: p.fills[0].time,
      source: "Seed",
      fills: p.fills,
      history: [{ time: p.fills[0].time, status: "Filled" }],
    })),
  );
  state.orders.sort((a, b) => b.created.localeCompare(a.created));
  for (let i = 0; i < 5; i++) {
    const wallet = state.wallets[i];
    state.activity.push({
      id: `a${i}`,
      time: new Date(demoNow - i * 17 * 60e3).toISOString(),
      type: i === 2 ? "Deposit Completed" : "Order Filled",
      walletId: wallet.id,
      marketId: i === 2 ? undefined : entries[i][1],
      description:
        i === 2
          ? "Treasury distribution completed"
          : `Bought ${entries[i][2]} · ${markets.find((m) => m.id === entries[i][1])!.shortName}`,
      status: "Completed",
      amount: i === 2 ? 500 : entries[i][3] * entries[i][4],
      ref: `seed-${i}`,
    });
  }
  const exposure = state.positions.reduce(
    (s, p) =>
      s +
      p.quantity *
        markets
          .find((m) => m.id === p.marketId)!
          .outcomes.find((o) => o.id === p.outcomeId)!.price,
    0,
  );
  const equity = state.wallets.reduce((s, w) => s + w.cash, 0) + exposure;
  const pnl =
    state.wallets.reduce((s, w) => s + w.realized, 0) +
    state.positions.reduce(
      (s, p) =>
        s +
        p.quantity *
          (markets
            .find((m) => m.id === p.marketId)!
            .outcomes.find((o) => o.id === p.outcomeId)!.price -
            p.averageEntry),
      0,
    );
  // Explicit synthetic price observations, shared by market charts and portfolio valuation.
  const path = [
    -0.14, -0.12, -0.135, -0.1, -0.11, -0.075, -0.09, -0.06, -0.08, -0.045,
    -0.065, -0.035, -0.04, -0.055, -0.02, -0.03, -0.005, -0.02, 0.005, -0.01,
    -0.052, -0.045, -0.02, -0.032, -0.01, -0.018, 0.012, -0.006, 0.018, 0.01, 0,
  ];
  const times = [
    ...Array.from({ length: 89 }, (_, i) => demoNow - (90 - i) * 864e5),
    ...Array.from({ length: 49 }, (_, i) => demoNow - (48 - i) * 3600e3),
  ];
  for (const [marketIndex, m] of markets.entries()) {
    const primary = m.outcomes[0].price;
    const weight = [1, 0.7, -0.55, 0.45, 0.35, 0.8][marketIndex];
    const histories = m.outcomes.map(
      () => [] as { time: number; value: number }[],
    );
    for (const time of times) {
      const progress =
        ((time - (demoNow - 90 * 864e5)) / (90 * 864e5)) * (path.length - 1);
      const left = Math.floor(progress),
        right = Math.min(path.length - 1, left + 1);
      const intraday = [
        0.006667, 0.009, 0.013, 0.011, 0.007, 0.003, 0.005, 0.011, 0.016, 0.014,
        0.018, 0.012, 0.009, 0.014, 0.021, 0.018, 0.013, 0.006, 0.002, 0.005,
        0.011, 0.006, 0.008, 0.005, 0.003333, 0.006, 0.01, 0.008, 0.004, -0.002,
        -0.006, -0.003, 0.002, 0.008, 0.012, 0.009, 0.004, -0.001, 0.003, 0.009,
        0.011, 0.006, 0.001, -0.003, 0.002, 0.006, 0.004, 0.001, 0,
      ];
      const offset =
        time >= demoNow - 48 * 3600e3
          ? intraday[Math.round((time - (demoNow - 48 * 3600e3)) / 3600e3)]
          : path[left] + (path[right] - path[left]) * (progress - left);
      const first = round(
        Math.max(0.03, Math.min(0.97, primary + offset * weight)),
      );
      m.outcomes.forEach((o, index) =>
        histories[index].push({
          time,
          value:
            index === 0
              ? first
              : round((o.price / (1 - primary)) * (1 - first)),
        }),
      );
    }
    m.outcomes.forEach((o, index) => {
      o.history = histories[index];
    });
  }
  const cash = state.wallets.reduce((sum, w) => sum + w.cash, 0);
  const realized = state.wallets.reduce((sum, w) => sum + w.realized, 0);
  state.snapshots = times.map((time, index) => {
    let value = 0,
      unrealized = 0;
    for (const p of state.positions) {
      const mark = markets
        .find((m) => m.id === p.marketId)!
        .outcomes.find((o) => o.id === p.outcomeId)!.history[index].value;
      value += p.quantity * mark;
      unrealized += p.quantity * (mark - p.averageEntry);
    }
    return {
      time,
      equity: round(cash + value),
      pnl: round(realized + unrealized),
    };
  });
  state.snapshots[state.snapshots.length - 1] = {
    time: demoNow,
    equity: round(equity),
    pnl: round(pnl),
  };
  return state;
}
