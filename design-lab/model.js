// Isolated demonstration model. This module never imports any production provider.
export const concepts = [
  {
    id: "forma",
    name: "Forma",
    font: "Onest",
    description: "Светлый рабочий стол",
    color: "#3949be",
    detail: "Спокойная навигация слева, заявка в центре внимания.",
  },
  {
    id: "dock",
    name: "Dock",
    font: "IBM Plex Sans",
    description: "Светлый профессиональный терминал",
    color: "#8b5b25",
    detail: "Точные колонки и собранная рабочая сетка без тёмных поверхностей.",
  },
  {
    id: "pulse",
    name: "Pulse",
    font: "Commissioner",
    description: "Торговля с нижней панелью",
    color: "#b13c36",
    detail: "Широкие таблицы и горизонтальная заявка всегда под рукой.",
  },
  {
    id: "index",
    name: "Index",
    font: "PT Serif / Golos Text",
    description: "Строгий табличный кабинет",
    color: "#244b64",
    detail: "Крупная типографика события и точная работа со строками.",
  },
  {
    id: "moss",
    name: "Moss",
    font: "Rubik",
    description: "Сначала кошельки, затем сделка",
    color: "#27675d",
    detail: "Мягкие поверхности, видимые балансы, простой выбор аккаунтов.",
  },
];
export const nav = [
  ["trade", "Торговля", "ChartNoAxesCombined"],
  ["wallets", "Кошельки", "Wallet"],
  ["deals", "Сделки", "Layers"],
  ["overview", "Обзор", "LayoutGrid"],
  ["funding", "Переводы", "ArrowDownUp"],
];
export const baseMarkets = [
  {
    id: "navi",
    event: "NAVI — G2 Esports",
    league: "CS2 · BLAST Premier",
    start: "Сегодня, 21:00",
    category: "esports",
    kind: "Победитель матча",
    teams: ["NAVI", "G2 Esports"],
    prices: [0.58, 0.42],
    tags: ["N", "G2"],
  },
  {
    id: "navi-map1",
    event: "NAVI — G2 Esports",
    league: "CS2 · BLAST Premier",
    start: "Сегодня, 21:00",
    category: "esports",
    kind: "Карта 1",
    teams: ["NAVI", "G2 Esports"],
    prices: [0.55, 0.45],
    tags: ["N", "G2"],
  },
  {
    id: "navi-map2",
    event: "NAVI — G2 Esports",
    league: "CS2 · BLAST Premier",
    start: "Сегодня, 21:00",
    category: "esports",
    kind: "Карта 2",
    teams: ["NAVI", "G2 Esports"],
    prices: [0.61, 0.39],
    tags: ["N", "G2"],
  },
  {
    id: "lakers",
    event: "Lakers — Celtics",
    league: "Баскетбол · NBA",
    start: "Завтра, 02:30",
    category: "basketball",
    kind: "Победитель матча",
    teams: ["Lakers", "Celtics"],
    prices: [0.46, 0.54],
    tags: ["LA", "B"],
  },
  {
    id: "vitality",
    event: "Vitality — Falcons",
    league: "CS2 · ESL Pro League",
    start: "Сегодня, 22:15",
    category: "esports",
    kind: "Победитель матча",
    teams: ["Vitality", "Falcons"],
    prices: [0.64, 0.36],
    tags: ["V", "F"],
  },
  {
    id: "vitality-map1",
    event: "Vitality — Falcons",
    league: "CS2 · ESL Pro League",
    start: "Сегодня, 22:15",
    category: "esports",
    kind: "Карта 1",
    teams: ["Vitality", "Falcons"],
    prices: [0.6, 0.4],
    tags: ["V", "F"],
  },
];
export const money = (n) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  }).format(Number(n) || 0);
export const num = (n, d = 2) =>
  new Intl.NumberFormat("ru-RU", { maximumFractionDigits: d }).format(
    Number(n) || 0,
  );
export const cents = (n) => num(n * 100, 1) + "¢";
export const uid = () => crypto.randomUUID();
export const time = (iso) =>
  new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short",
  }).format(new Date(iso));
export function fresh() {
  const wallets = ["Main", "Боба", "Slavik", "Стас"].map((name, i) => ({
    id: "w" + i,
    name,
    cash: [1200, 720, 420, 856][i],
    metamask: [350, 0, 120, 200][i],
    pnl: [28.4, -6.2, 12.6, 8.1][i],
    enabled: true,
    owner: "0x" + String(i + 1).repeat(40),
    address: "0x" + String(i + 5).repeat(40),
  }));
  return {
    wallets,
    markets: structuredClone(baseMarkets),
    hidden: [],
    selected: ["w0", "w1"],
    market: "navi",
    draft: {
      side: "buy",
      type: "limit",
      outcome: 0,
      price: "57",
      amount: "0",
      allocation: "each",
      mode: "parallel",
      tif: "GTC",
      custom: {},
      url: "",
    },
    positions: [
      {
        id: "p0",
        wallet: "w0",
        market: "navi",
        outcome: 0,
        qty: 64,
        average: 0.51,
      },
      {
        id: "p1",
        wallet: "w1",
        market: "navi",
        outcome: 0,
        qty: 32,
        average: 0.54,
      },
      {
        id: "p2",
        wallet: "w2",
        market: "lakers",
        outcome: 1,
        qty: 24,
        average: 0.49,
      },
    ],
    orders: [
      {
        id: "o0",
        wallet: "w0",
        market: "navi",
        outcome: 0,
        side: "buy",
        type: "limit",
        price: 0.55,
        qty: 40,
        filled: 10,
        status: "partial",
        created: "2026-12-19T12:31:00Z",
      },
      {
        id: "o1",
        wallet: "w1",
        market: "navi-map1",
        outcome: 1,
        side: "buy",
        type: "limit",
        price: 0.43,
        qty: 30,
        filled: 0,
        status: "open",
        created: "2026-12-19T12:28:00Z",
      },
      {
        id: "o2",
        wallet: "w2",
        market: "lakers",
        outcome: 1,
        side: "buy",
        type: "market",
        price: 0.49,
        qty: 24,
        filled: 24,
        status: "filled",
        created: "2026-12-19T11:51:00Z",
      },
    ],
    queue: null,
    history: [
      {
        id: "h0",
        title: "Куплены 24 доли Celtics",
        wallet: "Slavik",
        amount: -11.76,
        created: "2026-12-19T11:51:00Z",
      },
      {
        id: "h1",
        title: "Пополнение Polymarket",
        wallet: "Main",
        amount: 200,
        created: "2026-12-19T10:20:00Z",
      },
    ],
    transfers: [],
    settings: { density: "comfortable", confirm: true, notifications: true },
    funding: {
      wallet: "w1",
      amount: "0",
      direction: "deposit",
      network: "Ethereum",
    },
  };
}
export function market(s, id = s.market) {
  return s.markets.find((m) => m.id === id) || s.markets[0];
}
export function wallet(s, id) {
  return s.wallets.find((w) => w.id === id);
}
export function reserved(s, id) {
  return s.orders
    .filter(
      (o) =>
        o.wallet === id &&
        o.side === "buy" &&
        ["open", "partial"].includes(o.status),
    )
    .reduce((a, o) => a + (o.qty - o.filled) * o.price, 0);
}
export function available(s, id) {
  const w = wallet(s, id);
  return Math.max(0, (w?.cash || 0) - reserved(s, id));
}
export function positionValue(s, p) {
  return p.qty * (market(s, p.market)?.prices[p.outcome] || 0);
}
export function availableShares(s, p) {
  const reserved = s.orders
    .filter(
      (o) =>
        o.side === "sell" &&
        o.wallet === p.wallet &&
        o.market === p.market &&
        o.outcome === p.outcome &&
        ["open", "partial"].includes(o.status),
    )
    .reduce((sum, o) => sum + o.qty - o.filled, 0);
  return Math.max(0, p.qty - reserved);
}
export function equity(s, id) {
  return (
    (wallet(s, id)?.cash || 0) +
    s.positions
      .filter((p) => p.wallet === id)
      .reduce((a, p) => a + positionValue(s, p), 0)
  );
}
export function allocations(s) {
  const d = s.draft,
    ids = s.selected.filter((id) => wallet(s, id)?.enabled),
    amount = Number(d.amount) || 0;
  return ids.map((id) => ({
    id,
    amount:
      d.allocation === "manual"
        ? Number(d.custom[id] || 0)
        : d.allocation === "total"
          ? amount / Math.max(1, ids.length)
          : amount,
  }));
}
export function estimate(s) {
  const d = s.draft,
    m = market(s),
    price = d.type === "limit" ? Number(d.price) / 100 : m.prices[d.outcome],
    a = allocations(s),
    total = a.reduce((n, a) => n + a.amount, 0);
  return {
    price,
    total,
    shares: d.side === "buy" ? total / Math.max(0.01, price) : total,
    accounts: a.length,
  };
}
export function log(s, title, w, amount = 0) {
  s.history.unshift({
    id: uid(),
    title,
    wallet: w,
    amount,
    created: new Date().toISOString(),
  });
}
function buyPosition(s, o, qty) {
  let p = s.positions.find(
    (p) =>
      p.wallet === o.wallet && p.market === o.market && p.outcome === o.outcome,
  );
  if (p) {
    p.average = (p.average * p.qty + qty * o.price) / (p.qty + qty);
    p.qty += qty;
  } else
    s.positions.push({
      id: uid(),
      wallet: o.wallet,
      market: o.market,
      outcome: o.outcome,
      qty,
      average: o.price,
    });
}
export function fill(s, id, fraction = 1) {
  const o = s.orders.find((o) => o.id === id);
  if (!o || !["open", "partial"].includes(o.status))
    throw Error("Эта заявка уже завершена.");
  const left = o.qty - o.filled,
    qty = fraction === 1 ? left : Math.max(0.01, left * fraction),
    w = wallet(s, o.wallet);
  if (o.side === "buy") {
    if (w.cash + 1e-6 < qty * o.price)
      throw Error("Недостаточно денег на аккаунте.");
    w.cash -= qty * o.price;
    buyPosition(s, o, qty);
  } else {
    const p = s.positions.find(
      (p) =>
        p.wallet === o.wallet &&
        p.market === o.market &&
        p.outcome === o.outcome,
    );
    if (!p || p.qty + 1e-6 < qty)
      throw Error("Недостаточно долей для продажи.");
    p.qty -= qty;
    w.cash += qty * o.price;
  }
  o.filled += qty;
  o.status = o.qty - o.filled < 1e-6 ? "filled" : "partial";
  log(
    s,
    (o.side === "buy" ? "Покупка" : "Продажа") +
      " · " +
      market(s, o.market).teams[o.outcome],
    w.name,
    (o.side === "buy" ? -1 : 1) * qty * o.price,
  );
  if (
    o.status === "filled" &&
    s.queue?.order === o.id &&
    ["running", "paused"].includes(s.queue.status)
  ) {
    s.queue.cursor++;
    if (s.queue.cursor === s.queue.steps.length) {
      s.queue.status = "completed";
    } else startQueueStep(s);
  }
  return o;
}
function makeOrder(s, a) {
  const d = s.draft,
    m = market(s),
    e = estimate(s);
  if (
    !Number.isFinite(e.price) ||
    e.price <= 0 ||
    e.price >= 1 ||
    !Number.isFinite(a.amount) ||
    a.amount <= 0
  )
    throw Error("Укажите цену и сумму больше нуля.");
  const qty =
    d.side === "buy" ? Math.floor((a.amount / e.price) * 100) / 100 : a.amount;
  const w = wallet(s, a.id);
  if (d.side === "buy" && available(s, a.id) + 1e-6 < qty * e.price)
    throw Error("Не хватает денег на аккаунте " + w.name + ".");
  if (d.side === "sell") {
    const p = s.positions.find(
      (p) => p.wallet === a.id && p.market === m.id && p.outcome === d.outcome,
    );
    if (!p || availableShares(s, p) < qty)
      throw Error("На аккаунте " + w.name + " нет такого количества долей.");
  }
  return {
    id: uid(),
    wallet: a.id,
    market: m.id,
    outcome: d.outcome,
    side: d.side,
    type: d.type,
    price: e.price,
    qty,
    filled: 0,
    status: "open",
    created: new Date().toISOString(),
  };
}
export function submit(s) {
  const a = allocations(s);
  if (!a.length) throw Error("Выберите хотя бы один аккаунт.");
  const orders = a.map((x) => makeOrder(s, x));
  if (
    s.draft.mode === "sequential" &&
    s.draft.type === "limit" &&
    s.draft.side === "buy"
  ) {
    if (s.queue && !["completed", "stopped"].includes(s.queue.status))
      throw Error("Сначала завершите текущую очередь.");
    s.queue = {
      id: uid(),
      status: "running",
      cursor: 0,
      steps: orders,
      order: orders[0].id,
    };
    s.orders.unshift(orders[0]);
  } else {
    for (const o of orders) {
      s.orders.unshift(o);
      if (o.type === "market") fill(s, o.id);
    }
  }
  return orders;
}
function startQueueStep(s) {
  const q = s.queue;
  if (q.status !== "running") return;
  const o = q.steps[q.cursor];
  if (available(s, o.wallet) < o.qty * o.price) {
    q.status = "paused";
    return;
  }
  s.orders.unshift(o);
  q.order = o.id;
}
export function controlQueue(s, action) {
  if (!s.queue) throw Error("Очередь ещё не создана.");
  if (action === "stop") {
    const o = s.orders.find((o) => o.id === s.queue.order);
    if (o && ["open", "partial"].includes(o.status)) o.status = "cancelled";
    s.queue.status = "stopped";
  } else if (action === "pause") s.queue.status = "paused";
  else {
    if (s.queue.status !== "paused") return;
    s.queue.status = "running";
    if (!s.orders.some((o) => o.id === s.queue.steps[s.queue.cursor]?.id))
      startQueueStep(s);
  }
}
export function cancel(s, id) {
  const o = s.orders.find((o) => o.id === id);
  if (!o || !["open", "partial"].includes(o.status)) return;
  o.status = "cancelled";
  if (s.queue?.order === id) s.queue.status = "stopped";
  log(s, "Отменён остаток заявки", wallet(s, o.wallet).name);
}
export function sell(s, id, percent) {
  const p = s.positions.find((p) => p.id === id);
  if (!p) throw Error("Позиция не найдена.");
  const qty = (availableShares(s, p) * percent) / 100;
  if (!(qty > 0)) throw Error("Введите количество долей.");
  const m = market(s, p.market),
    price = Math.max(0.01, m.prices[p.outcome] - 0.01),
    w = wallet(s, p.wallet);
  p.qty -= qty;
  w.cash += qty * price;
  s.orders.unshift({
    id: uid(),
    wallet: p.wallet,
    market: p.market,
    outcome: p.outcome,
    side: "sell",
    type: "market",
    price,
    qty,
    filled: qty,
    status: "filled",
    created: new Date().toISOString(),
  });
  log(s, "Продажа · " + m.teams[p.outcome], w.name, qty * price);
}
export function transfer(s) {
  const f = s.funding,
    a = Number(f.amount),
    w = wallet(s, f.wallet),
    main = s.wallets[0];
  if (!(a > 0)) throw Error("Укажите сумму больше нуля.");
  if (f.direction === "deposit") {
    if (main.metamask < a) throw Error("Недостаточно USDC в MetaMask Main.");
    main.metamask -= a;
    w.cash += a;
  } else {
    if (available(s, w.id) < a)
      throw Error("Недостаточно свободных денег на Polymarket.");
    w.cash -= a;
    main.metamask += a;
  }
  s.transfers.unshift({
    id: uid(),
    wallet: w.name,
    direction: f.direction,
    amount: a,
    network: f.network,
    created: new Date().toISOString(),
  });
  log(
    s,
    f.direction === "deposit" ? "Пополнение Polymarket" : "Вывод в MetaMask",
    w.name,
    f.direction === "deposit" ? a : -a,
  );
}
