import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { seed } from "./fixtures/workspace";

const mock = vi.hoisted(() => ({ load: vi.fn(), save: vi.fn() }));
vi.mock("../src/domain/cloud", async (load) => ({
  ...(await load<typeof import("../src/domain/cloud")>()),
  fetchWorkspace: mock.load,
  saveWorkspace: mock.save,
}));
import { useWorkspace } from "../src/domain/store";

const event = "cs2-preservation-match";
function financialState() {
  const { wallets, orders, positions, funding, snapshots } =
    useWorkspace.getState().data;
  return structuredClone({ wallets, orders, positions, funding, snapshots });
}
beforeEach(async () => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useWorkspace.getState().resetSession();
  const data = seed();
  data.markets[0].eventSlug = event;
  for (const index of [1, 2])
    data.markets.push({
      ...structuredClone(data.markets[0]),
      id: `map-${index}`,
      slug: `${event}-map-${index}`,
    });
  mock.load.mockResolvedValue({ id: "workspace", revision: 1, data });
  mock.save.mockResolvedValue(2);
  await useWorkspace.getState().initialize();
});
afterEach(() => {
  useWorkspace.getState().resetSession();
  vi.clearAllTimers();
  vi.useRealTimers();
});

it("reopening a removed event restores its winner and maps while retaining other removals and all financial records", () => {
  const before = financialState();
  const store = useWorkspace.getState();
  const incoming = store.data.markets.filter(
    (market) => market.eventSlug === event,
  );
  store.hideMarket("fed");
  store.hideEvent(event);
  expect(useWorkspace.getState().data.hiddenMarkets).toEqual(
    expect.arrayContaining(["btc", "map-1", "map-2", "fed"]),
  );
  store.addMarkets(incoming, "btc");
  expect(useWorkspace.getState().data.hiddenMarkets).toEqual(["fed"]);
  expect(financialState()).toEqual(before);
});

it("background catalog refresh cannot reopen a deliberately removed event", () => {
  const before = financialState();
  const store = useWorkspace.getState();
  const incoming = store.data.markets.filter(
    (market) => market.eventSlug === event,
  );
  store.hideEvent(event);
  const hidden = [...useWorkspace.getState().data.hiddenMarkets];
  store.addMarkets(incoming);
  expect(useWorkspace.getState().data.hiddenMarkets).toEqual(hidden);
  expect(financialState()).toEqual(before);
});

it("saving a closed browser-style match tab preserves its catalog and financial records", () => {
  const before = financialState();
  const markets = structuredClone(useWorkspace.getState().data.markets);
  useWorkspace.getState().saveTradeDraft("view", {
    updatedAt: Date.now(),
    eventTabs: [],
    marketId: "",
    outcomeId: "",
  });
  expect(useWorkspace.getState().data.markets).toEqual(markets);
  expect(useWorkspace.getState().data.hiddenMarkets).toEqual([]);
  expect(financialState()).toEqual(before);
});
