"use client";
import type { SecureClient } from "@polymarket/client";
import { restoreTradingSession } from "./persistent-sessions";
import { useWorkspace } from "./store";
import {
  ownerClients,
  subscribeWalletSessions,
  tradingClients,
  walletSessionEpoch,
} from "./wallet-sessions";

/** Account-wide signals trigger verified server reads, never financial writes from WS payloads. */
export function startWalletUpdates(workspaceId: string) {
  const epoch = walletSessionEpoch();
  let stopped = false;
  type Watch = {
    walletId: string;
    client?: SecureClient;
    closed: boolean;
    stream?: Awaited<ReturnType<SecureClient["subscribe"]>>;
    timer?: ReturnType<typeof setTimeout>;
    busy: boolean;
    pending: boolean;
    last: number;
  };
  const watches = new Map<string, Watch>();
  const readingWallets = new Set<string>();
  let reads = 0;
  const restoredAt = new Map<string, number>();
  const restoring = new Set<string>();
  function restoreSavedAccess() {
    if (!valid() || document.visibilityState !== "visible") return;
    for (const wallet of useWorkspace.getState().data.wallets) {
      if (restoring.size >= 2) break;
      if (
        wallet.archived ||
        !wallet.enabled ||
        restoring.has(wallet.id) ||
        Date.now() - (restoredAt.get(wallet.id) ?? 0) < 60000
      )
        continue;
      restoring.add(wallet.id);
      restoredAt.set(wallet.id, Date.now());
      void restoreTradingSession(wallet).finally(() => {
        restoring.delete(wallet.id);
        restoreSavedAccess();
      });
    }
  }
  const valid = () =>
    !stopped &&
    epoch === walletSessionEpoch() &&
    useWorkspace.getState().workspaceId === workspaceId;
  function close(watch: Watch) {
    watch.closed = true;
    clearTimeout(watch.timer);
    void watch.stream?.close().catch(() => {});
  }
  function signal(id: string, watch: Watch) {
    if (!valid() || watch.closed || document.visibilityState !== "visible")
      return;
    watch.pending = true;
    if (watch.busy || watch.timer) return;
    watch.timer = setTimeout(
      async () => {
        watch.timer = undefined;
        const wallet = useWorkspace
          .getState()
          .data.wallets.find((w) => w.id === watch.walletId && !w.archived);
        if (!valid() || watch.closed || !wallet) return;
        if (reads >= 2 || readingWallets.has(watch.walletId)) {
          signal(id, watch);
          return;
        }
        reads++;
        readingWallets.add(watch.walletId);
        watch.busy = true;
        watch.pending = false;
        watch.last = Date.now();
        try {
          const { syncWallet } = await import("./live-wallet");
          if (!valid() || watch.closed) return;
          await syncWallet(wallet, false, [], undefined, watch.client);
          if (valid() && !watch.closed) await useWorkspace.getState().refresh();
        } catch {
          // Keep confirmed data. Foreground balance reconciliation retries later.
        } finally {
          reads--;
          readingWallets.delete(watch.walletId);
          watch.busy = false;
          if (watch.pending) signal(id, watch);
        }
      },
      Math.max(300, watch.last + 2000 - Date.now()),
    );
  }
  function reconcile() {
    if (!valid()) {
      for (const watch of watches.values()) close(watch);
      watches.clear();
      return;
    }
    const desired = new Map<
      string,
      { walletId: string; client?: SecureClient }
    >();
    for (const wallet of useWorkspace.getState().data.wallets) {
      if (wallet.archived) continue;
      const address = wallet.tradingWalletAddress.toLowerCase();
      const session = tradingClients.get(address);
      const owner = ownerClients.get(address);
      if (owner)
        desired.set(`${wallet.id}:owner`, {
          walletId: wallet.id,
          client: owner,
        });
      if (session && session.session.validUntil * 1000 > Date.now() + 30000)
        desired.set(`${wallet.id}:session`, {
          walletId: wallet.id,
          client: session.client,
        });
      if (
        !owner &&
        !(session && session.session.validUntil * 1000 > Date.now() + 30000)
      )
        desired.set(`${wallet.id}:public`, { walletId: wallet.id });
    }
    for (const [id, watch] of watches)
      if (!desired.has(id) || desired.get(id)?.client !== watch.client) {
        close(watch);
        watches.delete(id);
      }
    for (const [id, { client, walletId }] of desired) {
      if (watches.has(id)) continue;
      const watch: Watch = {
        walletId,
        client,
        closed: false,
        busy: false,
        pending: false,
        last: 0,
      };
      watches.set(id, watch);
      if (!client) {
        signal(id, watch);
        continue;
      }
      void (async () => {
        try {
          const stream = await client.subscribe([{ topic: "user" }]);
          if (!valid() || watch.closed) {
            await stream.close();
            return;
          }
          watch.stream = stream;
          // Also reconcile fills missed while the stream was disconnected.
          signal(id, watch);
          for await (const event of stream) {
            if (!valid() || watch.closed) break;
            if (event.type === "order" || event.type === "trade")
              signal(id, watch);
          }
        } catch {
          // SDK reconnects internally; a terminated subscription is retried below.
        } finally {
          close(watch);
          if (watches.get(id) === watch) watches.delete(id);
        }
      })();
    }
  }
  const unsubscribe = subscribeWalletSessions(reconcile);
  const unwatch = useWorkspace.subscribe((state, previous) => {
    if (
      state.workspaceId !== previous.workspaceId ||
      state.data.wallets !== previous.data.wallets
    )
      reconcile();
  });
  const retry = setInterval(() => {
    restoreSavedAccess();
    reconcile();
    // A connected but silent stream is not proof that no fill occurred.
    for (const [id, watch] of watches)
      if (Date.now() - watch.last >= (watch.client ? 10000 : 5000) - 300)
        signal(id, watch);
  }, 5000);
  restoreSavedAccess();
  reconcile();
  return () => {
    stopped = true;
    unsubscribe();
    unwatch();
    clearInterval(retry);
    for (const watch of watches.values()) close(watch);
    watches.clear();
  };
}
