"use client";
import { createSecureClient } from "@polymarket/client";
import { privateKey } from "@polymarket/client/viem";
import type { SessionKey, ApiKeyCreds } from "@polymarket/client";
import type { Wallet } from "./types";
import type { SavedSession } from "./saved-session";
import { polymarketEnvironment } from "./polymarket-environment";
import {
  activeTradingSession,
  tradingClients,
  tradingSessionErrors,
  restoringTradingSessions,
  notifyWalletSessions,
  walletSessionEpoch,
  updatingPersistentSessions,
} from "./wallet-sessions";

type Result = {
  session: SessionKey | null;
  secret?: Pick<SavedSession, "key" | "credentials">;
  reason?: string;
  error?: string;
};
class SessionAccessError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
const generations = new Map<string, number>();
export { updatingPersistentSessions } from "./wallet-sessions";
export function invalidateSessionRestore(wallet: Wallet) {
  const address = wallet.tradingWalletAddress.toLowerCase();
  generations.set(address, (generations.get(address) ?? 0) + 1);
}
export async function sessionRequest(
  wallet: Wallet,
  action: "save" | "restore" | "forget",
  secret?: SavedSession,
) {
  const response = await fetch("/api/wallets/session", {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      walletId: wallet.id,
      action,
      ...(secret ? { secret } : {}),
    }),
    signal: AbortSignal.timeout(40000),
  });
  const body = (await response.json()) as Result;
  if (!response.ok) {
    throw new SessionAccessError(
      body.error ?? "Не удалось восстановить торговый доступ.",
      response.status,
    );
  }
  return body;
}
const pending = new Map<string, { epoch: number; promise: Promise<void> }>();
export async function restoreTradingSession(wallet: Wallet) {
  const address = wallet.tradingWalletAddress.toLowerCase();
  const epoch = walletSessionEpoch();
  if (updatingPersistentSessions.has(address)) return;
  const generation = generations.get(address);
  const valid = () =>
    epoch === walletSessionEpoch() && generation === generations.get(address);
  const previous = pending.get(address);
  if (previous?.epoch === epoch) return previous.promise;
  const promise = (async () => {
    restoringTradingSessions.add(address);
    notifyWalletSessions();
    try {
      const body = await sessionRequest(wallet, "restore");
      if (!valid()) return;
      if (!body.session || !body.secret) {
        if (tradingClients.get(address)?.persistent)
          tradingClients.delete(address);
        if (body.reason) tradingSessionErrors.set(address, body.reason);
        else tradingSessionErrors.delete(address);
        return;
      }
      const local = activeTradingSession(address);
      if (
        !local?.persistent ||
        local.session.address.toLowerCase() !==
          body.session.address.toLowerCase()
      ) {
        const client = await createSecureClient({
          environment: polymarketEnvironment,
          wallet: wallet.tradingWalletAddress,
          signer: privateKey(body.secret.key as `0x${string}`),
          credentials: body.secret.credentials as ApiKeyCreds,
        });
        if (!valid()) return;
        tradingClients.set(address, {
          client,
          session: body.session,
          persistent: true,
        });
      }
      tradingSessionErrors.delete(address);
    } catch (error) {
      if (valid()) {
        if (error instanceof SessionAccessError && error.status === 409)
          tradingClients.delete(address);
        tradingSessionErrors.set(
          address,
          error instanceof Error
            ? error.message
            : "Не удалось восстановить торговый доступ.",
        );
      }
    } finally {
      if (epoch === walletSessionEpoch()) {
        restoringTradingSessions.delete(address);
        notifyWalletSessions();
      }
    }
  })();
  pending.set(address, { epoch, promise });
  try {
    await promise;
  } finally {
    if (pending.get(address)?.promise === promise) pending.delete(address);
  }
}
