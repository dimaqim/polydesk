import { expect, it } from "vitest";
import {
  walletAvatars,
  walletAvatarIndex,
} from "../src/components/wallet-avatar";
it("offers fifty distinct 3D avatars with stable assignment independent of editable names", () => {
  expect(walletAvatars).toHaveLength(50);
  expect(new Set(walletAvatars).size).toBe(50);
  expect(walletAvatarIndex("0xABC")).toBe(walletAvatarIndex("0xabc"));
  for (const id of [
    "main-wallet",
    "slavik-wallet",
    "stas-wallet",
    "bob-wallet",
  ])
    expect(walletAvatarIndex(id)).toBeGreaterThanOrEqual(0);
});
