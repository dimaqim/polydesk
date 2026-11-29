"use client";
import type { SecureClient } from "@polymarket/client";
import { useWorkspace } from "./store";
import {
  ownerClients,
  tradingClients,
  subscribeWalletSessions,
  walletSessionEpoch,
} from "./wallet-sessions";

/** Account-wide signals trigger verified server reads, never financial writes from WS payloads. */
export function startWalletUpdates(workspaceId: string) {
  const epoch = walletSessionEpoch();
  let stopped = false;
  type Watch = {
    client: SecureClient;
    closed: boolean;
    stream?: Awaited<ReturnType<SecureClient["subscribe"]>>;
    timer?: ReturnType<typeof setTimeout>;
    busy: boolean;
    pending: boolean;
    last: number;
  };
  const watches = new Map<string, Watch>();
  let reads = 0;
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
    if (!valid() || watch.closed) return;
    watch.pending = true;
    if (watch.busy || watch.timer) return;
    watch.timer = setTimeout(
      async () => {
        watch.timer = undefined;
        const wallet = useWorkspace
          .getState()
          .data.wallets.find((w) => w.id === id && !w.archived);
        if (!valid() || watch.closed || !wallet) return;
        if (reads >= 2) {
          signal(id, watch);
          return;
        }
        reads++;
        watch.busy = true;
        watch.pending = false;
        watch.last = Date.now();
        try {
          const { syncWallet } = await import("./live-wallet");
          if (!valid() || watch.closed) return;
          await syncWallet(wallet);
          if (valid() && !watch.closed) await useWorkspace.getState().refresh();
        } catch {
          // Keep confirmed data. Foreground balance reconciliation retries later.
        } finally {
          reads--;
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
    const desired = new Map<string, SecureClient>();
    for (const wallet of useWorkspace.getState().data.wallets) {
      if (wallet.archived) continue;
      const address = wallet.tradingWalletAddress.toLowerCase();
      const session = tradingClients.get(address);
      const client =
        ownerClients.get(address) ??
        (session && session.session.validUntil * 1000 > Date.now() + 30000
          ? session.client
          : undefined);
      if (client) desired.set(wallet.id, client);
    }
    for (const [id, watch] of watches)
      if (desired.get(id) !== watch.client) {
        close(watch);
        watches.delete(id);
      }
    for (const [id, client] of desired) {
      if (watches.has(id)) continue;
      const watch: Watch = {
        client,
        closed: false,
        busy: false,
        pending: false,
        last: 0,
      };
      watches.set(id, watch);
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
  const retry = setInterval(reconcile, 15000);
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
