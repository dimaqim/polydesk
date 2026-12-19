import { describe, expect, it } from "vitest";
import { seed } from "./fixtures/workspace";
import { preserveLiveMarkets } from "../src/domain/live-market";
import { workspaceDocument } from "../src/domain/cloud";
import { migrate } from "../src/domain/persistence";
function market() {
  const result = seed().markets[0];
  result.source = "polymarket";
  result.status = "Open";
  result.acceptingOrders = true;
  result.outcomes.forEach((o, i) => {
    o.tokenId = String(i + 100);
    o.history = [];
  });
  return result;
}
describe("live quotes across workspace synchronization", () => {
  it("keeps validated stream levels and history while accepting server metadata", () => {
    const remote = market();
    const live = structuredClone(remote);
    Object.assign(live.outcomes[0], {
      quoteUpdatedAt: 3000,
      price: 0.51,
      bids: [{ price: 0.5, quantity: 12 }],
      asks: [],
      history: [{ time: 3000, value: 0.51 }],
    });
    remote.name = "Updated title";
    remote.outcomes[0].history = [{ time: 1000, value: 0.4 }];
    const merged = preserveLiveMarkets([live], [remote])[0];
    expect(merged.name).toBe("Updated title");
    expect(merged.outcomes[0]).toMatchObject({
      price: 0.51,
      bids: [{ price: 0.5, quantity: 12 }],
      asks: [],
      quoteUpdatedAt: 3000,
    });
    expect(merged.outcomes[0].history).toEqual([
      { time: 1000, value: 0.4 },
      { time: 3000, value: 0.51 },
    ]);
    expect(remote.outcomes[0].quoteUpdatedAt).toBeUndefined();
  });
  it("does not restore cached levels after a genuine empty snapshot", () => {
    const remote = market();
    const live = structuredClone(remote);
    Object.assign(live.outcomes[0], {
      quoteUpdatedAt: 3000,
      bids: [],
      asks: [],
    });
    expect(preserveLiveMarkets([live], [remote])[0].outcomes[0]).toMatchObject({
      bids: [],
      asks: [],
    });
  });
  it("never carries quotes across changed token identities", () => {
    const remote = market();
    const live = structuredClone(remote);
    live.outcomes[0].quoteUpdatedAt = 3000;
    live.outcomes[0].history = [{ time: 3000, value: 0.9 }];
    remote.outcomes[0].tokenId = "999";
    expect(preserveLiveMarkets([live], [remote])[0].outcomes[0]).toEqual(
      remote.outcomes[0],
    );
  });
  it("clears levels when the server closes a market and does not reopen stream-resolved markets", () => {
    const remote = market();
    const live = structuredClone(remote);
    live.outcomes[0].quoteUpdatedAt = 3000;
    remote.status = "Closed";
    expect(preserveLiveMarkets([live], [remote])[0].outcomes[0]).toMatchObject({
      bids: [],
      asks: [],
    });
    live.status = "Closed";
    live.outcomes[0].price = 1;
    remote.status = "Open";
    const closed = preserveLiveMarkets([live], [remote])[0];
    expect(closed).toMatchObject({ status: "Closed", acceptingOrders: false });
    expect(closed.outcomes[0]).toMatchObject({ price: 1, bids: [], asks: [] });
  });
  it("does not persist or trust a saved browser freshness marker", () => {
    const state = seed();
    state.markets[0] = market();
    state.markets[0].outcomes[0].quoteUpdatedAt = 3000;
    expect(workspaceDocument(state).markets[0].outcomes[0]).not.toHaveProperty(
      "quoteUpdatedAt",
    );
    expect(migrate(state).markets[0].outcomes[0]).not.toHaveProperty(
      "quoteUpdatedAt",
    );
  });
});
