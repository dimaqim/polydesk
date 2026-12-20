import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  save: vi.fn(),
  place: vi.fn(),
}));
vi.mock("../src/domain/cloud", async (load) => ({
  ...(await load<typeof import("../src/domain/cloud")>()),
  fetchWorkspace: mocks.load,
  saveWorkspace: mocks.save,
}));
vi.mock("../src/domain/live-wallet", () => ({ placeLiveOrders: mocks.place }));
import { useWorkspace } from "../src/domain/store";
import { seed } from "./fixtures/workspace";
import type { OrderRequest } from "../src/domain/types";
let state: ReturnType<typeof seed>;
beforeEach(async () => {
  vi.clearAllMocks();
  useWorkspace.getState().resetSession();
  state = seed();
  state.orders = [];
  state.markets[0].status = "Open";
  state.markets[0].acceptingOrders = true;
  state.positions = state.wallets.slice(0, 4).map((w, i) => ({
    ...state.positions[0],
    id: `p-${i}`,
    walletId: w.id,
    marketId: state.markets[0].id,
    outcomeId: state.markets[0].outcomes[0].id,
    quantity: 12.3456,
    status: "Open",
  }));
  mocks.load.mockImplementation(async () => ({
    id: "workspace",
    revision: 1,
    data: structuredClone(state),
  }));
  mocks.save.mockResolvedValue(2);
  mocks.place.mockImplementation(async (_state, request: OrderRequest) =>
    request.allocations.map((a) => ({
      walletId: a.walletId,
      orderId: `accepted-${a.walletId}`,
    })),
  );
  await useWorkspace.getState().initialize();
});
it("groups the same outcome across four accounts and sells only unreserved rounded shares", async () => {
  state.orders = [
    {
      ...seed().orders[0],
      walletId: state.positions[0].walletId,
      marketId: state.markets[0].id,
      outcomeId: state.markets[0].outcomes[0].id,
      side: "Sell",
      quantity: 2,
      filled: 0,
      remaining: 2,
      active: true,
      status: "Open",
    },
  ];
  useWorkspace.setState({ data: structuredClone(state) });
  await useWorkspace.getState().close(
    state.positions.map((p) => p.id),
    100,
    "Limit",
    0.8,
  );
  expect(mocks.place).toHaveBeenCalledTimes(1);
  const request = mocks.place.mock.calls[0][1];
  expect(request).toMatchObject({
    side: "Sell",
    type: "Limit",
    tif: "GTC",
    limitPrice: 0.8,
  });
  expect(request.allocations.map((a: { amount: number }) => a.amount)).toEqual([
    10.34, 12.34, 12.34, 12.34,
  ]);
  expect(
    new Set(request.allocations.map((a: { walletId: string }) => a.walletId))
      .size,
  ).toBe(4);
});
it("blocks repeated clicks while a sale is in flight", async () => {
  let finish!: (value: unknown) => void;
  mocks.place.mockReturnValue(
    new Promise((r) => {
      finish = r;
    }),
  );
  const first = useWorkspace
    .getState()
    .close([state.positions[0].id], 100, "Market", 0);
  await expect(
    useWorkspace.getState().close([state.positions[0].id], 100, "Market", 0),
  ).rejects.toThrow("уже отправляется");
  await vi.waitFor(() => expect(mocks.place).toHaveBeenCalledTimes(1));
  finish([{ walletId: state.positions[0].walletId, orderId: "accepted" }]);
  await first;
});
it("does not report an accepted sale as rejected when the following workspace read is delayed", async () => {
  mocks.load.mockRejectedValue(Error("Read delayed"));
  await expect(
    useWorkspace.getState().close([state.positions[0].id], 100, "Market", 0),
  ).resolves.toBeUndefined();
  expect(useWorkspace.getState().toast).toContain("приняты Polymarket");
  expect(mocks.place).toHaveBeenCalledTimes(1);
});
it("never sends a sale for a settled market", async () => {
  state.markets[0].status = "Closed";
  useWorkspace.setState({ data: state });
  await expect(
    useWorkspace.getState().close([state.positions[0].id], 100, "Market", 0),
  ).rejects.toThrow("Нет позиций");
  expect(mocks.place).not.toHaveBeenCalled();
});

it("pauses new trades reversibly without cancelling existing orders or changing holdings", async () => {
  const wallet = state.wallets[0];
  const position = state.positions[0];
  state.orders = [{ ...seed().orders[0], walletId: wallet.id }];
  const orders = structuredClone(state.orders);
  const positions = structuredClone(state.positions);
  useWorkspace.setState({ data: structuredClone(state) });
  useWorkspace.getState().select([wallet.id]);
  useWorkspace.getState().updateWallet(wallet.id, wallet.name, false);
  expect(useWorkspace.getState().data.selectedWallets).not.toContain(wallet.id);
  expect(useWorkspace.getState().data.orders).toEqual(orders);
  expect(useWorkspace.getState().data.positions).toEqual(positions);
  await expect(
    useWorkspace.getState().close([position.id], 100, "Market", 0),
  ).rejects.toThrow("Нет позиций");
  expect(mocks.place).not.toHaveBeenCalled();
  useWorkspace.getState().updateWallet(wallet.id, wallet.name, true);
  await expect(
    useWorkspace.getState().close([position.id], 100, "Market", 0),
  ).resolves.toBeUndefined();
  expect(mocks.place).toHaveBeenCalledTimes(1);
});
