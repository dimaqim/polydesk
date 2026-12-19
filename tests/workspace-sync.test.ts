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
