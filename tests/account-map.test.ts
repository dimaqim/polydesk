import { describe, expect, it } from "vitest";
import { accountMap } from "../src/domain/account-map";
import type { Wallet } from "../src/domain/types";
const main = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";
function wallet(
  id: string,
  owner: string,
  name: string,
  archived = false,
): Wallet {
  return {
    id,
    name,
    signerAddress: owner,
    tradingWalletAddress: "0x3333333333333333333333333333333333333333",
    walletType: "injected",
    connectionStatus: "Connected",
    signingMode: "wallet",
    enabled: true,
    cash: 0,
    realized: 0,
    color: "#a991d5",
    archived,
  };
}
describe("account address map", () => {
  it("shows a legacy Main as 1 without treating its label as a verified funding source", () => {
    const groups = accountMap([
      wallet("second", other, "2"),
      wallet("legacy", main, "Main"),
    ]);
    expect(groups.map((g) => g.name)).toEqual(["1", "2"]);
    expect(groups[0].main).toBe(false);
  });
  it("separates identical names owned by different people and keeps history under its actual owner", () => {
    const groups = accountMap(
      [wallet("old", main, "Boba", true), wallet("active", other, "Boba")],
      main,
    );
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      name: "1",
      owner: main,
      main: true,
      trading: [],
    });
    expect(groups[0].archived.map((w) => w.id)).toEqual(["old"]);
    expect(groups[1].trading.map((w) => w.id)).toEqual(["active"]);
  });
  it("matches mixed-case owners, prefers the active name, and retains unconfigured owners", () => {
    const owner = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";
    const old = wallet(
      "old",
      owner.toUpperCase().replace("0X", "0x"),
      "Old",
      true,
    );
    const active = wallet("active", owner, "Current");
    const unconfigured = wallet("pending", other, "Not set up", true);
    const groups = accountMap(
      [
        old,
        active,
        unconfigured,
        { ...active, id: "watch", signerAddress: "" },
      ],
      main,
    );
    expect(groups).toHaveLength(3);
    expect(groups[0]).toMatchObject({
      name: "1",
      trading: [],
      archived: [],
    });
    expect(groups.find((g) => g.name === "Current")).toMatchObject({
      trading: [active],
      archived: [old],
    });
    expect(groups.find((g) => g.owner === other)?.trading).toEqual([]);
  });
});
