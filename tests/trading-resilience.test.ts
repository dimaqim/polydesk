import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { OrderRequest, Wallet } from "../src/domain/types";
import { seed } from "./fixtures/workspace";

const mocks = vi.hoisted(() => ({
  book: vi.fn(),
  session: vi.fn(),
  workspace: null as null | {
    workspaceId: string;
    data: { wallets: Wallet[] };
    refresh: () => Promise<void>;
  },
}));
vi.mock("../src/domain/store", () => ({
  useWorkspace: { getState: () => mocks.workspace, subscribe: () => () => {} },
}));
vi.mock("@polymarket/client", async (load) => ({
  ...(await load<typeof import("@polymarket/client")>()),
  createPublicClient: () => ({ fetchOrderBook: mocks.book }),
}));
vi.mock("../src/domain/wallet-sessions", async (load) => ({
  ...(await load<typeof import("../src/domain/wallet-sessions")>()),
  activeTradingSession: mocks.session,
}));
import {
  beginTradeProgress,
  clearTradeProgress,
  failTradeProgress,
  tradeProgressSnapshot,
  updateTradeProgress,
} from "../src/domain/trade-progress";
import { startWalletUpdates } from "../src/domain/wallet-updates";
import { placeLiveOrders, syncWallet } from "../src/domain/live-wallet";
import {
  clearWalletSessions,
  ownerClients,
} from "../src/domain/wallet-sessions";

let state: ReturnType<typeof seed>;
let request: OrderRequest;
let readDelay: number;
let placements: { walletId: string; time: number }[];
let rejected: Set<string>;
let uncertain: Set<string>;
let generation = 0;
let postDelay = 0,
  activePosts = 0,
  peakPosts = 0;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  ownerClients.clear();
  readDelay = 0;
  postDelay = 0;
  activePosts = 0;
  peakPosts = 0;
  placements = [];
  rejected = new Set();
  uncertain = new Set();
  state = seed();
  state.wallets = Array.from({ length: 20 }, (_, index) => ({
    ...state.wallets[0],
    id: `resilience-${++generation}`,
    name: `Счёт ${index + 1}`,
    tradingWalletAddress: `0x${(index + 1).toString(16).padStart(40, "0")}`,
    archived: false,
    enabled: true,
  }));
  state.markets[0].source = "polymarket";
  state.markets[0].status = "Open";
  state.markets[0].acceptingOrders = true;
  state.markets[0].outcomes[0].tokenId = "123";
  request = {
    id: `batch-${generation}`,
    marketId: state.markets[0].id,
    outcomeId: state.markets[0].outcomes[0].id,
    side: "Buy",
    type: "Market",
    tif: "FAK",
    limitPrice: 0,
    maxPrice: 0.99,
    slippage: 2,
    allocations: state.wallets.map((wallet) => ({
      walletId: wallet.id,
      amount: 1,
    })),
  };
  mocks.book.mockResolvedValue({
    tickSize: 0.01,
    minOrderSize: 1,
    asks: [{ price: "0.6", size: "100" }],
    bids: [{ price: "0.59", size: "100" }],
  });
  const clients = new Map(
    state.wallets.map((wallet) => [
      wallet.tradingWalletAddress.toLowerCase(),
      {
        credentials: {},
        account: { signer: "test-signer" },
        fetchClosedOnlyMode: async () => false,
        placeMarketOrder: vi.fn(async () => {
          placements.push({ walletId: wallet.id, time: Date.now() });
          if (postDelay) {
            activePosts++;
            peakPosts = Math.max(peakPosts, activePosts);
            await new Promise((resolve) => setTimeout(resolve, postDelay));
            activePosts--;
          }
          if (uncertain.has(wallet.id))
            throw Object.assign(new Error("Connection lost after POST"), {
              name: "TransportError",
            });
          return rejected.has(wallet.id)
            ? { ok: false, message: `Счёт ${wallet.id}: ограничение площадки` }
            : { ok: true, orderId: `accepted-${wallet.id}` };
        }),
      },
    ]),
  );
  mocks.session.mockImplementation((address: string) => ({
    client: clients.get(address.toLowerCase()),
  }));
  // Make the platform's timeout clock deterministic without changing the application.
  vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
    const controller = new AbortController();
    setTimeout(
      () => controller.abort(new DOMException("Timed out", "TimeoutError")),
      milliseconds,
    );
    return controller.signal;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.startsWith("/api/markets"))
        return Response.json({ markets: state.markets });
      if (url.includes("geoblock")) return Response.json({ blocked: false });
      if (url.startsWith("/api/wallets/readiness"))
        return Response.json({
          verified: true,
          deployed: true,
          approved: true,
        });
      if (url === "/api/wallets/sync") {
        if (readDelay)
          await new Promise((resolve) => setTimeout(resolve, readDelay));
        return Response.json({});
      }
      throw Error("Unexpected test endpoint");
    }),
  );
});
afterEach(() => {
  clearTradeProgress();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  ownerClients.clear();
});

it("does not serialize twenty submissions behind five-second status-index delays or submit twice", async () => {
  readDelay = 5000;
  const pending = placeLiveOrders(state, request);
  await vi.advanceTimersByTimeAsync(105000);
  const receipts = await pending;
  expect(receipts.map((receipt) => receipt.walletId)).toEqual(
    request.allocations.map((allocation) => allocation.walletId),
  );
  expect(
    receipts.every((receipt) => receipt.orderId?.startsWith("accepted-")),
  ).toBe(true);
  expect(placements).toHaveLength(20);
  expect(new Set(placements.map((placement) => placement.walletId)).size).toBe(
    20,
  );
  const spread =
    Math.max(...placements.map((placement) => placement.time)) -
    Math.min(...placements.map((placement) => placement.time));
  expect(
    spread,
    "Slow financial readback must not impose 95 seconds of scheduling delay",
  ).toBeLessThan(10000);
  // Acceptance is not a fill: the adapter never fabricates a local position/order snapshot.
  expect(state.orders.some((order) => order.id.startsWith("accepted-"))).toBe(
    false,
  );
});

it("preserves nineteen accepted receipts when one of twenty accounts is rejected", async () => {
  rejected.add(state.wallets[7].id);
  const receipts = await placeLiveOrders(state, request);
  expect(receipts).toHaveLength(20);
  expect(receipts.filter((receipt) => receipt.orderId)).toHaveLength(19);
  expect(receipts[7]).toMatchObject({
    walletId: state.wallets[7].id,
    error: expect.stringContaining("ограничение площадки"),
  });
  expect(placements).toHaveLength(20);
  expect(receipts.map((receipt) => receipt.walletId)).toEqual(
    request.allocations.map((allocation) => allocation.walletId),
  );
});

it("abandons a stalled read and allows a later verified retry instead of pinning wallet reconciliation forever", async () => {
  const wallet = state.wallets[0];
  let release!: (value: Response) => void;
  const original = fetch;
  let first = true;
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, options?: RequestInit) => {
      if (url !== "/api/wallets/sync" || !first) return original(url, options);
      first = false;
      return new Promise<Response>((resolve, reject) => {
        release = resolve;
        options?.signal?.addEventListener(
          "abort",
          () => reject(options.signal?.reason),
          { once: true },
        );
      });
    }),
  );
  let settled = false;
  const stuck = syncWallet(wallet).then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  try {
    await vi.advanceTimersByTimeAsync(60000);
    expect(
      settled,
      "Do not release a read while the server's 60-second reconciliation may still commit",
    ).toBe(false);
    await vi.advanceTimersByTimeAsync(10000);
    expect(
      settled,
      "A hung upstream call must not occupy a global reconciliation slot forever",
    ).toBe(true);
  } finally {
    release(Response.json({}));
    await stuck;
  }
  await syncWallet(wallet);
  expect(
    vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/wallets/sync"),
  ).toHaveLength(2);
});

it("reconciles all twenty unsigned accounts fairly with at most two concurrent reads", async () => {
  state.wallets = state.wallets.map((wallet) => ({
    ...wallet,
    enabled: false,
  }));
  mocks.session.mockReturnValue(undefined);
  mocks.workspace = {
    workspaceId: "scale-workspace",
    data: { wallets: state.wallets },
    refresh: async () => {},
  };
  vi.stubGlobal("document", { visibilityState: "visible" });
  const seen = new Set<string>(),
    inFlight = new Set<string>();
  let peak = 0;
  let duplicate = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url !== "/api/wallets/sync") throw Error("Unexpected endpoint");
      const { walletId } = JSON.parse(options?.body as string);
      if (inFlight.has(walletId)) duplicate = true;
      inFlight.add(walletId);
      seen.add(walletId);
      peak = Math.max(peak, inFlight.size);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      inFlight.delete(walletId);
      return Response.json({});
    }),
  );
  const stop = startWalletUpdates("scale-workspace");
  try {
    await vi.advanceTimersByTimeAsync(20000);
    expect(
      seen.size,
      "Every account must get an initial read rather than repeatedly servicing the first few",
    ).toBe(20);
    expect(peak).toBeLessThanOrEqual(2);
    expect(duplicate).toBe(false);
  } finally {
    stop();
    await vi.advanceTimersByTimeAsync(1500);
  }
});

it("retains an uncertain transport outcome separately from nineteen definite results without posting it twice", async () => {
  const unknown = state.wallets[2].id,
    denied = state.wallets[9].id;
  uncertain.add(unknown);
  rejected.add(denied);
  const receipts = await placeLiveOrders(state, request);
  const pending = receipts.find((receipt) => receipt.walletId === unknown)!;
  expect(pending).toMatchObject({ uncertain: true });
  expect(pending.orderId).toBeUndefined();
  expect(pending.error).not.toMatch(/не отправлена|не отправлено/i);
  expect(receipts.find((receipt) => receipt.walletId === denied)).toMatchObject(
    { error: expect.stringContaining("ограничение площадки") },
  );
  expect(receipts.filter((receipt) => receipt.orderId)).toHaveLength(18);
  expect(
    placements.filter((placement) => placement.walletId === unknown),
  ).toHaveLength(1);
});
it("does not classify a transport failure before posting as an ambiguous accepted order", async () => {
  mocks.book.mockRejectedValue(
    Object.assign(new Error("Book read unavailable"), {
      name: "TransportError",
    }),
  );
  await expect(placeLiveOrders(state, request)).rejects.toThrow(
    "Book read unavailable",
  );
  expect(placements).toHaveLength(0);
});
it("a definite rejection on one wallet cannot release a peer's uncertain-outcome lock", () => {
  beginTradeProgress(request);
  updateTradeProgress(
    request.id,
    state.wallets[0].id,
    "Принято",
    "venue-accepted",
  );
  updateTradeProgress(
    request.id,
    state.wallets[1].id,
    "Результат отправки неизвестен",
  );
  failTradeProgress(
    request.id,
    "Площадка отклонила заявку",
    state.wallets[2].id,
  );
  expect(
    tradeProgressSnapshot().find(
      (entry) => entry.walletId === state.wallets[0].id,
    ),
  ).toMatchObject({ orderId: "venue-accepted" });
  expect(
    tradeProgressSnapshot().find(
      (entry) => entry.walletId === state.wallets[1].id,
    )?.failed,
  ).not.toBe(true);
  expect(
    tradeProgressSnapshot().find(
      (entry) => entry.walletId === state.wallets[2].id,
    )?.failed,
  ).toBe(true);
});
it("validates the entire allocation batch before any wallet can post", async () => {
  request.allocations.at(-1)!.amount = 0;
  await expect(placeLiveOrders(state, request)).rejects.toThrow(
    "положительную сумму",
  );
  expect(placements).toHaveLength(0);
});

it("bounds posting pressure while sending twenty independent accounts concurrently", async () => {
  postDelay = 100;
  const pending = placeLiveOrders(state, request);
  await vi.advanceTimersByTimeAsync(2000);
  const receipts = await pending;
  expect(receipts.filter((receipt) => receipt.orderId)).toHaveLength(20);
  expect(peakPosts).toBeGreaterThan(1);
  expect(peakPosts).toBeLessThanOrEqual(4);
});
it("rejects duplicate wallet allocations before any order can be posted", async () => {
  request.allocations.push({ ...request.allocations[0] });
  await expect(placeLiveOrders(state, request)).rejects.toThrow("один раз");
  expect(placements).toHaveLength(0);
});

it("returns a single ambiguous submission for verification instead of throwing an all-rejected error", async () => {
  request.allocations = request.allocations.slice(0, 1);
  uncertain.add(request.allocations[0].walletId);
  const receipts = await placeLiveOrders(state, request);
  expect(receipts).toHaveLength(1);
  expect(receipts[0]).toMatchObject({
    walletId: request.allocations[0].walletId,
    uncertain: true,
  });
  expect(receipts[0].orderId).toBeUndefined();
  expect(placements).toHaveLength(1);
});

it("honors a wallet pause during readiness and before untouched batch accounts without affecting accepted peers", async () => {
  postDelay = 100;
  const paused = new Set<string>();
  const waiting = state.wallets[0].id;
  const untouched = state.wallets.at(-1)!.id;
  const readiness: string[] = [];
  const originalFetch = fetch;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/wallets/readiness")) {
        const walletId = new URL(url, "http://localhost").searchParams.get(
          "walletId",
        )!;
        readiness.push(walletId);
        if (walletId === waiting)
          await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return originalFetch(url, init);
    }),
  );
  const pending = placeLiveOrders(state, request, undefined, {
    canSubmit: (walletId) => !paused.has(walletId),
  });
  await vi.advanceTimersByTimeAsync(1);
  paused.add(waiting);
  paused.add(untouched);
  await vi.advanceTimersByTimeAsync(2000);
  const receipts = await pending;
  expect(placements).toHaveLength(18);
  expect(placements.some((entry) => paused.has(entry.walletId))).toBe(false);
  expect(readiness).toContain(waiting);
  expect(readiness).not.toContain(untouched);
  expect(receipts.filter((receipt) => receipt.orderId)).toHaveLength(18);
  expect(receipts.filter((receipt) => receipt.uncertain)).toHaveLength(0);
  for (const walletId of paused)
    expect(
      receipts.find((receipt) => receipt.walletId === walletId),
    ).toMatchObject({
      error: expect.stringContaining("приостановлена"),
    });
});

it("returns twenty accepted receipts without waiting for delayed background verification", async () => {
  readDelay = 5000;
  const onVerified = vi.fn(async () => {});
  let returned = false;
  const pending = placeLiveOrders(state, request, undefined, {
    backgroundVerification: true,
    onVerified,
  }).then((receipts) => {
    returned = true;
    return receipts;
  });
  await vi.advanceTimersByTimeAsync(1);
  expect(returned).toBe(true);
  expect((await pending).filter((receipt) => receipt.orderId)).toHaveLength(20);
  expect(placements).toHaveLength(20);
  expect(onVerified).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(30000);
  expect(onVerified).toHaveBeenCalledTimes(20);
});

it("stops unsent accounts after logout without discarding already accepted receipts", async () => {
  postDelay = 100;
  const pending = placeLiveOrders(state, request);
  await vi.advanceTimersByTimeAsync(1);
  expect(placements).toHaveLength(4);
  clearWalletSessions();
  await vi.advanceTimersByTimeAsync(1000);
  const receipts = await pending;
  expect(placements).toHaveLength(4);
  expect(receipts.filter((receipt) => receipt.orderId)).toHaveLength(4);
  expect(receipts.filter((receipt) => receipt.uncertain)).toHaveLength(0);
  expect(
    receipts
      .slice(4)
      .every((receipt) => receipt.error?.includes("Сеанс завершён")),
  ).toBe(true);
});
