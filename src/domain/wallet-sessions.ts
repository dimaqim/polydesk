import type { SecureClient, SessionKey } from "@polymarket/client";
// Tab memory only. Never serialize clients, API credentials or session secrets.
export const ownerClients = new Map<string, SecureClient>();
export const relayerOwners = new Set<string>();
export const tradingClients = new Map<
  string,
  { client: SecureClient; session: SessionKey }
>();
/** Leave time for submission; an expired or unrelated grant cannot replace an owner signature. */
export function activeTradingSession(address: string, time = Date.now()) {
  const local = tradingClients.get(address.toLowerCase());
  return local &&
    local.session.validUntil * 1000 > time + 30000 &&
    local.session.scopes.includes("CLOB")
    ? local
    : undefined;
}
// Exact signed orders authorize one frozen queue only. RAM only, never persisted.
export const preparedQueueOrders = new Map<
  string,
  {
    wallet: string;
    fingerprint: string;
    client: SecureClient;
    order: Awaited<ReturnType<SecureClient["createLimitOrder"]>>;
  }
>();
let version = 0;
let epoch = 0;
export const walletSessionEpoch = () => epoch;
const listeners = new Set<() => void>();
export const subscribeWalletSessions = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const walletSessionsVersion = () => version;
export function notifyWalletSessions() {
  version++;
  for (const fn of listeners) fn();
}
export function clearWalletSessions() {
  epoch++;
  ownerClients.clear();
  relayerOwners.clear();
  tradingClients.clear();
  preparedQueueOrders.clear();
  notifyWalletSessions();
}
