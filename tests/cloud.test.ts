import { safeRedirect } from "../src/lib/safe-redirect";
import { describe, it, expect } from "vitest";
import { emptyWorkspace } from "../src/domain/empty";
import { workspaceDocument, workspaceFromCloud } from "../src/domain/cloud";
import { fundingNetworks, fundingSourceSchema } from "../src/domain/bridge";
import { sameOrigin } from "../src/lib/request-origin";
describe("production cloud boundary", () => {
  it("allows only known same-site redirect destinations", () => {
    expect(safeRedirect("/accounts")).toBe("/accounts");
    expect(safeRedirect("/wallets")).toBe("/wallets");
    expect(safeRedirect("/login?mode=recovery")).toBe("/login?mode=recovery");
    for (const unsafe of [
      "//evil.invalid",
      "/\\evil.invalid",
      "https://evil.invalid",
      "javascript:alert(1)",
      "/api/workspace",
    ])
      expect(safeRedirect(unsafe)).toBe("/");
  });
  it("round-trips only public Main coordinates and rejects a token from another network", () => {
    const state = emptyWorkspace();
    const network = fundingNetworks[1];
    state.settings.fundingSource = {
      address: "0x1111111111111111111111111111111111111111",
      chainId: network.chain.id,
      token: network.token,
    };
    const doc = workspaceDocument(state);
    const restored = workspaceFromCloud({
      id: "workspace",
      revision: 1,
      ...doc,
      wallets: [],
      markets: [],
      orders: [],
      positions: [],
      funding: [],
      snapshots: [],
      activity: [],
    });
    expect(restored.data.settings.fundingSource).toEqual(
      state.settings.fundingSource,
    );
    expect(Object.keys(doc.preferences.settings.fundingSource!).sort()).toEqual(
      ["address", "chainId", "token"],
    );
    expect(
      fundingSourceSchema.safeParse({
        ...state.settings.fundingSource,
        chainId: 137,
      }).success,
    ).toBe(false);
    expect(
      fundingSourceSchema.safeParse({
        ...state.settings.fundingSource,
        address: "not-an-address",
      }).success,
    ).toBe(false);
    expect(restored.data.treasury).toBe(0);
  });
  it("accepts PostgreSQL timestamps with UTC offsets", () => {
    const raw = {
      id: "workspace",
      revision: 1,
      preferences: {},
      wallets: [],
      markets: [],
      orders: [],
      positions: [],
      funding: [],
      snapshots: [],
      activity: [
        {
          id: "event",
          time: "2026-11-28T12:00:00+00:00",
          type: "Wallet Added",
          description: "Кошелёк добавлен",
          status: "Completed",
        },
      ],
    };
    expect(workspaceFromCloud(raw).data.activity).toHaveLength(1);
  });
  it("starts without fabricated wallets, prices, balances or history", () => {
    const s = emptyWorkspace();
    expect(s.wallets).toEqual([]);
    expect(s.markets).toEqual([]);
    expect(s.orders).toEqual([]);
    expect(s.positions).toEqual([]);
    expect(s.activity).toEqual([]);
    expect(s.snapshots).toEqual([]);
    expect(s.treasury).toBe(0);
  });
  it("never sends financial fields or wallet secrets through metadata synchronization", () => {
    const s = emptyWorkspace();
    s.wallets.push({
      id: "w",
      name: "Мой кошелёк",
      tradingWalletAddress: "0x0000000000000000000000000000000000000001",
      signerAddress: "",
      walletType: "watch",
      connectionStatus: "Watching",
      signingMode: "none",
      enabled: true,
      cash: 999,
      realized: 123,
      color: "#a991d5",
    });
    const doc = workspaceDocument(s);
    expect(doc.wallets[0]).not.toHaveProperty("cash");
    expect(doc.wallets[0]).not.toHaveProperty("realized");
    s.wallets[0].archived = true;
    expect(workspaceDocument(s).wallets[0]).not.toHaveProperty("archived");
    expect(doc).not.toHaveProperty("orders");
    expect(doc).not.toHaveProperty("positions");
    expect(doc).not.toHaveProperty("treasury");
  });
  it("loads empty cloud workspaces and tolerates nullable database metadata", () => {
    const r = workspaceFromCloud({
      id: "owner-workspace",
      revision: 0,
      preferences: {},
      wallets: [],
      markets: [],
      orders: [],
      positions: [],
      funding: [],
      snapshots: [],
      activity: [],
    });
    expect(r.data).toEqual(emptyWorkspace());
  });
  it("rejects foreign origins but accepts a public host in front of Next's internal URL", () => {
    const valid = new Request("http://0.0.0.0:3000/api/workspace", {
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    });
    expect(sameOrigin(valid)).toBe(true);
    expect(
      sameOrigin(
        new Request("http://localhost:3000/api/workspace", {
          headers: {
            host: "localhost:3000",
            origin: "https://attacker.invalid",
          },
        }),
      ),
    ).toBe(false);
    expect(sameOrigin(new Request("http://localhost:3000/api/workspace"))).toBe(
      false,
    );
  });
});
