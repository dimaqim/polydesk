import { describe, expect, it } from "vitest";
import { emptyWorkspace } from "../src/domain/empty";
import { workspaceDocument } from "../src/domain/cloud";
import { rebaseWorkspace } from "../src/domain/workspace-merge";
import { newestDraft, tradeDraftSchema } from "../src/domain/trade-draft";
import { demoWallet } from "./fixtures/workspace";

describe("concurrent metadata recovery", () => {
  it("preserves server balances and fills while reapplying only local preference edits", () => {
    const original = emptyWorkspace();
    original.wallets = [demoWallet(0)];
    const base = workspaceDocument(original);
    const local = structuredClone(original);
    local.settings.tradeDrafts = {
      match: { updatedAt: 2, amount: "1", limit: "0.11" },
    };
    local.wallets[0].name = "Renamed";
    const remote = structuredClone(original);
    remote.wallets[0].cash = 4;
    remote.wallets[0].realized = 1.35;
    remote.settings.compact = true;
    remote.settings.tradeDrafts = { another: { updatedAt: 3, amount: "2" } };
    const merged = rebaseWorkspace(base, local, remote);
    expect(merged.wallets[0]).toMatchObject({
      name: "Renamed",
      cash: 4,
      realized: 1.35,
    });
    expect(merged.settings.compact).toBe(true);
    expect(merged.settings.tradeDrafts).toEqual({
      ...local.settings.tradeDrafts,
      ...remote.settings.tradeDrafts,
    });
    expect(remote.wallets[0].name).toBe(original.wallets[0].name);
  });
  it("keeps a newer cloud draft and does not resurrect an account removed elsewhere", () => {
    const original = emptyWorkspace();
    original.wallets = [demoWallet(0)];
    const local = structuredClone(original);
    local.selectedWallets = [local.wallets[0].id];
    local.settings.tradeDrafts = { match: { updatedAt: 2, amount: "1" } };
    const remote = emptyWorkspace();
    remote.settings.tradeDrafts = { match: { updatedAt: 3, amount: "2" } };
    const merged = rebaseWorkspace(workspaceDocument(original), local, remote);
    expect(merged.wallets).toEqual([]);
    expect(merged.selectedWallets).toEqual([]);
    expect(merged.settings.tradeDrafts?.match.amount).toBe("2");
  });
  it("recovers zero-valued drafts and rejects invalid buffers without financial data", () => {
    expect(emptyWorkspace().settings.defaultAmount).toBe(0);
    expect(
      newestDraft({ updatedAt: 1, amount: "0" }, { updatedAt: 2, amount: "1" })
        ?.amount,
    ).toBe("1");
    expect(newestDraft({ updatedAt: "invalid", amount: "1" })).toBeUndefined();
    expect(
      tradeDraftSchema.parse({
        updatedAt: 1,
        amount: "0",
        cash: 999,
        privateKey: "secret",
      }),
    ).toEqual({ updatedAt: 1, amount: "0" });
  });
});
it("merges independent position hiding and restoration across tabs without changing holdings", () => {
  const original = emptyWorkspace();
  original.settings.hiddenPositions = ["old"];
  const base = workspaceDocument(original),
    local = structuredClone(original),
    remote = structuredClone(original);
  local.settings.hiddenPositions = ["mine"];
  remote.settings.hiddenPositions = ["old", "other"];
  const merged = rebaseWorkspace(base, local, remote);
  expect(merged.settings.hiddenPositions?.sort()).toEqual(["mine", "other"]);
  expect(merged.positions).toEqual(remote.positions);
});
