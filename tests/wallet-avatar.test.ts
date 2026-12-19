import { expect, it } from "vitest";
import { walletIcons, walletIconIndex } from "../src/components/wallet-avatar";
it("offers fifty distinct icons with stable assignment independent of editable names", () => {
  expect(walletIcons).toHaveLength(50);
  expect(new Set(walletIcons).size).toBe(50);
  expect(walletIconIndex("0xABC")).toBe(walletIconIndex("0xabc"));
  for (const id of [
    "main-wallet",
    "slavik-wallet",
    "stas-wallet",
    "bob-wallet",
  ])
    expect(walletIconIndex(id)).toBeGreaterThanOrEqual(0);
});
