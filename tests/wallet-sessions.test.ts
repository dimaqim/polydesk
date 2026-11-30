import { afterEach, expect, it } from "vitest";
import type { SecureClient, SessionKey } from "@polymarket/client";
import {
  activeTradingSession,
  clearWalletSessions,
  tradingClients,
} from "../src/domain/wallet-sessions";
const address = "0x1111111111111111111111111111111111111111";
const now = 1800000000000;
function grant(seconds: number, scopes: string[] = ["CLOB"]) {
  const local = {
    client: {} as SecureClient,
    session: { validUntil: now / 1000 + seconds, scopes } as SessionKey,
  };
  tradingClients.set(address, local);
  return local;
}
afterEach(() => clearWalletSessions());
it("reuses an account's authorized CLOB signer without requiring its MetaMask owner", () => {
  const local = grant(3600);
  expect(activeTradingSession(address.toUpperCase(), now)).toBe(local);
  expect(activeTradingSession("another-account", now)).toBeUndefined();
});
it("does not offer expired, expiring or unrelated sessions for CLOB trading", () => {
  for (const seconds of [-1, 0, 29, 30]) {
    grant(seconds);
    expect(activeTradingSession(address, now)).toBeUndefined();
  }
  grant(3600, ["COMBOSRFQ"]);
  expect(activeTradingSession(address, now)).toBeUndefined();
});
it("clears trading authorization from memory on logout", () => {
  grant(3600);
  clearWalletSessions();
  expect(activeTradingSession(address, now)).toBeUndefined();
});
