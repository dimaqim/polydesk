import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn() }));
vi.mock("../src/domain/cloud", async (load) => ({
  ...(await load<typeof import("../src/domain/cloud")>()),
  fetchWorkspace: mock.load,
  saveWorkspace: mock.save,
}));
import { useWorkspace } from "../src/domain/store";
import { emptyWorkspace } from "../src/domain/empty";
beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useWorkspace.getState().resetSession();
  mock.load.mockResolvedValue({
    id: "workspace",
    revision: 1,
    data: emptyWorkspace(),
  });
  mock.save.mockResolvedValue(2);
  await useWorkspace.getState().initialize();
});
afterEach(() => {
  useWorkspace.getState().resetSession();
  vi.useRealTimers();
});
it("keeps unsaved draft inputs after a transient failure and retries them", async () => {
  mock.save.mockRejectedValueOnce(Error("offline"));
  useWorkspace
    .getState()
    .saveTradeDraft("match", { updatedAt: 2, amount: "1", limit: "0.11" });
  await useWorkspace.getState().flush();
  expect(useWorkspace.getState().syncStatus).toBe("error");
  expect(useWorkspace.getState().data.settings.tradeDrafts?.match.amount).toBe(
    "1",
  );
  await useWorkspace.getState().retrySave();
  expect(useWorkspace.getState().syncStatus).toBe("saved");
  expect(mock.save).toHaveBeenLastCalledWith(
    expect.objectContaining({
      preferences: expect.objectContaining({
        settings: expect.objectContaining({
          tradeDrafts: { match: { updatedAt: 2, amount: "1", limit: "0.11" } },
        }),
      }),
    }),
    1,
  );
});
it("recovers a revision conflict without overwriting unrelated cloud settings", async () => {
  const remote = emptyWorkspace();
  remote.settings.compact = true;
  mock.save
    .mockRejectedValueOnce(Object.assign(Error("conflict"), { conflict: true }))
    .mockResolvedValue(3);
  mock.load.mockResolvedValue({ id: "workspace", revision: 2, data: remote });
  useWorkspace
    .getState()
    .saveTradeDraft("match", { updatedAt: 2, amount: "1" });
  await useWorkspace.getState().flush();
  expect(useWorkspace.getState().syncStatus).toBe("saved");
  expect(useWorkspace.getState().data.settings).toMatchObject({
    compact: true,
    tradeDrafts: { match: { amount: "1" } },
  });
  expect(mock.save).toHaveBeenCalledTimes(2);
  expect(mock.save.mock.calls[1][1]).toBe(2);
});
it("coalesces rapid edits into one cloud write", async () => {
  for (const amount of ["1", "12", "12.3"])
    useWorkspace
      .getState()
      .saveTradeDraft("match", { updatedAt: Date.now(), amount });
  await vi.advanceTimersByTimeAsync(599);
  expect(mock.save).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(mock.save).toHaveBeenCalledTimes(1);
  expect(
    mock.save.mock.calls[0][0].preferences.settings.tradeDrafts.match.amount,
  ).toBe("12.3");
});
it("does not restore an old user's in-flight refresh after logout", async () => {
  let finish!: (value: unknown) => void;
  mock.load.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const refreshing = useWorkspace.getState().refresh();
  useWorkspace.getState().resetSession();
  finish({ id: "old-workspace", revision: 99, data: emptyWorkspace() });
  await refreshing;
  expect(useWorkspace.getState().workspaceId).toBe("");
  expect(useWorkspace.getState().ready).toBe(false);
});
it("wallet synchronization updates balances without wiping the active live book", async () => {
  const { seed } = await import("./fixtures/workspace");
  const remote = seed();
  remote.markets[0].source = "polymarket";
  remote.markets[0].status = "Open";
  remote.markets[0].outcomes[0].tokenId = "123";
  remote.wallets[0].cash = 7;
  useWorkspace.setState({ data: structuredClone(remote) });
  useWorkspace.getState().updateQuotes(remote.markets[0].id, [
    {
      tokenId: "123",
      time: 9000000000000,
      price: 0.51,
      bids: [{ price: 0.5, quantity: 12 }],
      asks: [],
    },
  ]);
  mock.load.mockResolvedValue({ id: "workspace", revision: 2, data: remote });
  await useWorkspace.getState().refresh();
  expect(useWorkspace.getState().data.wallets[0].cash).toBe(7);
  expect(useWorkspace.getState().data.markets[0].outcomes[0]).toMatchObject({
    price: 0.51,
    bids: [{ price: 0.5, quantity: 12 }],
    asks: [],
  });
});
it("preference validation does not remove the stream freshness marker", async () => {
  const { seed } = await import("./fixtures/workspace");
  const state = seed();
  state.markets[0].source = "polymarket";
  state.markets[0].status = "Open";
  state.markets[0].outcomes[0].tokenId = "123";
  useWorkspace.setState({ data: state });
  useWorkspace
    .getState()
    .updateQuotes(state.markets[0].id, [
      { tokenId: "123", time: Date.now(), price: 0.51, bids: [], asks: [] },
    ]);
  useWorkspace.getState().settings({ compact: true });
  expect(useWorkspace.getState().data.settings.compact).toBe(true);
  expect(useWorkspace.getState().data.markets[0].outcomes[0]).toMatchObject({
    price: 0.51,
    bids: [],
    asks: [],
    quoteUpdatedAt: expect.any(Number),
  });
});
it("continues retrying unsaved edits after several transient outages and stops after logout", async () => {
  mock.save.mockRejectedValue(Error("offline"));
  useWorkspace.getState().settings({ compact: true });
  await useWorkspace.getState().flush();
  for (let i = 0; i < 5; i++) await vi.advanceTimersByTimeAsync(30000);
  expect(mock.save.mock.calls.length).toBeGreaterThan(4);
  expect(useWorkspace.getState().syncStatus).toBe("error");
  expect(useWorkspace.getState().data.settings.compact).toBe(true);
  useWorkspace.getState().resetSession();
  const count = mock.save.mock.calls.length;
  await vi.advanceTimersByTimeAsync(60000);
  expect(mock.save).toHaveBeenCalledTimes(count);
});
it("keeps invalid writes visible without retrying them forever", async () => {
  mock.save.mockRejectedValue(
    Object.assign(Error("invalid"), { retryable: false }),
  );
  useWorkspace.getState().settings({ compact: true });
  await useWorkspace.getState().flush();
  await vi.advanceTimersByTimeAsync(120000);
  expect(mock.save).toHaveBeenCalledTimes(1);
  expect(useWorkspace.getState().syncStatus).toBe("error");
});
