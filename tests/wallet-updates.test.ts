import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  epoch: 0,
  clients: new Map(),
  sessions: new Map(),
  listeners: new Set<() => void>(),
  stateListeners: new Set<() => void>(),
  sync: vi.fn(),
  refresh: vi.fn(),
  restore: vi.fn(),
  state: {
    workspaceId: "workspace",
    data: {
      wallets: [
        {
          id: "boba",
          tradingWalletAddress: "0xabc",
          archived: false,
          enabled: true,
        },
      ],
    },
  },
}));
vi.mock("../src/domain/wallet-sessions", () => ({
  ownerClients: mocks.clients,
  tradingClients: mocks.sessions,
  walletSessionEpoch: () => mocks.epoch,
  subscribeWalletSessions: (fn: () => void) => {
    mocks.listeners.add(fn);
    return () => mocks.listeners.delete(fn);
  },
}));
vi.mock("../src/domain/store", () => ({
  useWorkspace: {
    getState: () => ({ ...mocks.state, refresh: mocks.refresh }),
    subscribe: (fn: () => void) => {
      mocks.stateListeners.add(fn);
      return () => mocks.stateListeners.delete(fn);
    },
  },
}));
vi.mock("../src/domain/live-wallet", () => ({ syncWallet: mocks.sync }));
vi.mock("../src/domain/persistent-sessions", () => ({
  restoreTradingSession: mocks.restore,
}));
import { startWalletUpdates } from "../src/domain/wallet-updates";
let stop: (() => void) | undefined;
let emit: (type: string) => void;
let closed: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal("document", { visibilityState: "visible" });
  mocks.epoch = 0;
  mocks.clients.clear();
  mocks.sessions.clear();
  mocks.state.data.wallets[0].archived = false;
  mocks.sync.mockResolvedValue(undefined);
  mocks.refresh.mockResolvedValue(undefined);
  mocks.restore.mockResolvedValue(undefined);
  const messages: { type: string }[] = [];
  let resolve: ((r: IteratorResult<{ type: string }>) => void) | undefined;
  closed = vi.fn(async () => {
    resolve?.({ done: true, value: undefined });
  });
  const stream = {
    close: closed,
    [Symbol.asyncIterator]() {
      return this;
    },
    next() {
      return messages.length
        ? Promise.resolve({ done: false, value: messages.shift()! })
        : new Promise<IteratorResult<{ type: string }>>((r) => {
            resolve = r;
          });
    },
  };
  emit = (type) => {
    if (resolve) {
      const next = resolve;
      resolve = undefined;
      next({ done: false, value: { type } });
    } else messages.push({ type });
  };
  mocks.clients.set("0xabc", { subscribe: vi.fn(async () => stream) });
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("coalesces user events into verified reads, keeps one subscription across metadata refreshes", async () => {
  stop = startWalletUpdates("workspace");
  await vi.advanceTimersByTimeAsync(300);
  expect(mocks.sync).toHaveBeenCalledTimes(1);
  emit("order");
  emit("trade");
  emit("order");
  await vi.advanceTimersByTimeAsync(1700);
  expect(mocks.sync).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(300);
  expect(mocks.sync).toHaveBeenCalledTimes(2);
  expect(mocks.refresh).toHaveBeenCalledTimes(2);
  for (const fn of mocks.listeners) fn();
  expect(mocks.clients.get("0xabc").subscribe).toHaveBeenCalledTimes(1);
});
it("closes and discards pending events after archive or logout", async () => {
  stop = startWalletUpdates("workspace");
  await vi.advanceTimersByTimeAsync(300);
  emit("order");
  mocks.state.data.wallets[0].archived = true;
  for (const fn of mocks.listeners) fn();
  await vi.advanceTimersByTimeAsync(5000);
  expect(closed).toHaveBeenCalled();
  expect(mocks.sync).toHaveBeenCalledTimes(1);
  mocks.epoch++;
  for (const fn of mocks.listeners) fn();
  expect(mocks.clients.get("0xabc").subscribe).toHaveBeenCalledTimes(1);
});
it("reconciles public holdings without an in-memory signer or a wallet prompt", async () => {
  mocks.clients.clear();
  stop = startWalletUpdates("workspace");
  await vi.advanceTimersByTimeAsync(60000);
  expect(mocks.sync).toHaveBeenCalled();
  expect(
    mocks.sync.mock.calls.every(
      (call) => call[1] === false && call[4] === undefined,
    ),
  ).toBe(true);
});
it("restores saved access on startup and starts verified subscriptions without a wallet prompt", async () => {
  const client = mocks.clients.get("0xabc");
  mocks.clients.clear();
  mocks.restore.mockImplementationOnce(async () => {
    mocks.sessions.set("0xabc", {
      client,
      session: { validUntil: Date.now() / 1000 + 3600 },
    });
    for (const fn of mocks.listeners) fn();
  });
  stop = startWalletUpdates("workspace");
  await vi.advanceTimersByTimeAsync(300);
  expect(mocks.restore).toHaveBeenCalledTimes(1);
  expect(client.subscribe).toHaveBeenCalledTimes(1);
  expect(mocks.sync).toHaveBeenCalledTimes(1);
});
it("reconciles a silent stream periodically so a missed trade frame cannot leave an order open forever", async () => {
  stop = startWalletUpdates("workspace");
  await vi.advanceTimersByTimeAsync(16000);
  expect(mocks.sync.mock.calls.length).toBeGreaterThanOrEqual(2);
});
it("subscribes and reads with both the owner and session signers instead of replacing one with the other", async () => {
  let finish: ((r: IteratorResult<never>) => void) | undefined;
  const session = {
    subscribe: vi.fn(async () => ({
      close: async () => finish?.({ done: true, value: undefined }),
      [Symbol.asyncIterator]() {
        return this;
      },
      next: () =>
        new Promise<IteratorResult<never>>((resolve) => {
          finish = resolve;
        }),
    })),
  };
  mocks.sessions.set("0xabc", {
    client: session,
    session: { validUntil: Date.now() / 1000 + 3600 },
  });
  stop = startWalletUpdates("workspace");
  await vi.advanceTimersByTimeAsync(1500);
  expect(session.subscribe).toHaveBeenCalledTimes(1);
  expect(mocks.clients.get("0xabc").subscribe).toHaveBeenCalledTimes(1);
  expect(mocks.sync.mock.calls.map((call) => call[4])).toEqual(
    expect.arrayContaining([session, mocks.clients.get("0xabc")]),
  );
});
it("pauses unsigned reconciliation in hidden tabs and removes an archived public watcher", async () => {
  mocks.clients.clear();
  stop = startWalletUpdates("workspace");
  await vi.advanceTimersByTimeAsync(500);
  const before = mocks.sync.mock.calls.length;
  vi.stubGlobal("document", { visibilityState: "hidden" });
  await vi.advanceTimersByTimeAsync(20000);
  expect(mocks.sync).toHaveBeenCalledTimes(before);
  vi.stubGlobal("document", { visibilityState: "visible" });
  await vi.advanceTimersByTimeAsync(6000);
  expect(mocks.sync.mock.calls.length).toBeGreaterThan(before);
  const resumed = mocks.sync.mock.calls.length;
  mocks.state.data.wallets[0].archived = true;
  for (const fn of mocks.listeners) fn();
  await vi.advanceTimersByTimeAsync(20000);
  expect(mocks.sync).toHaveBeenCalledTimes(resumed);
});
it("automatically reconciles unsigned accounts again within the five-second fallback interval", async () => {
  mocks.clients.clear();
  stop = startWalletUpdates("workspace");
  await vi.advanceTimersByTimeAsync(300);
  expect(mocks.sync).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5000);
  expect(mocks.sync).toHaveBeenCalledTimes(2);
});
