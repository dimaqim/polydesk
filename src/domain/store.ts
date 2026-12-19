"use client";
import { create } from "zustand";
import {
  beginTradeProgress,
  updateTradeProgress,
  failTradeProgress,
  clearTradeProgress,
  clearVerifiedTradeProgress,
  tradeProgressSnapshot,
} from "./trade-progress";
import { clearWalletSessions } from "./wallet-sessions";
import { uid } from "./utils";
import { pendingOrderReads } from "./order-observations";
import { sellableShares, tradablePosition } from "./position-management";
import type { TradeDraft } from "./trade-draft";
import { rebaseWorkspace } from "./workspace-merge";
import { preserveLiveMarkets } from "./live-market";
import { emptyWorkspace } from "./empty";
import { eventKey } from "./market-groups";
import { fetchWorkspace, saveWorkspace, workspaceDocument } from "./cloud";
import { log, now } from "./engine";
import { migrate } from "./persistence";
import type { QuoteUpdate } from "./market-stream";
import type {
  AutomationRule,
  Market,
  FundingRequest,
  OrderRequest,
  OrderType,
  Settings,
  State,
} from "./types";
export const WORKSPACE_KEY = "polydesk.workspace.v1";
interface Store {
  data: State;
  ready: boolean;
  error: string;
  toast: string;
  initialize: () => Promise<void>;
  resetSession: () => void;
  retrySave: () => Promise<void>;
  workspaceId: string;
  syncStatus: "loading" | "saved" | "saving" | "error";
  refresh: () => Promise<void>;
  refreshBalances: () => Promise<void>;
  attachWallet: (address: string, signer?: string, name?: string) => void;
  sync: (raw: unknown) => void;
  clearToast: () => void;
  select: (ids: string[]) => void;
  addMarkets: (markets: Market[], selectedId?: string) => void;
  updateQuotes: (
    marketId: string,
    updates: QuoteUpdate[],
    winner?: string,
  ) => void;
  hideMarket: (id: string) => void;
  hideEvent: (key: string) => void;
  execute: (
    r: OrderRequest,
  ) => Promise<{ walletId: string; orderId?: string; error?: string }[]>;
  amend: (id: string, price: number) => Promise<void>;
  close: (
    ids: string[],
    percentage: number,
    type: OrderType,
    price: number,
  ) => Promise<void>;
  cancel: (ids: string[]) => Promise<void>;
  fund: (r: FundingRequest) => Promise<void>;
  addWallet: (count?: number) => void;
  updateWallet: (id: string, name: string, enabled: boolean) => void;
  removeWallets: (ids: string[], restore?: boolean) => Promise<void>;
  saveRule: (rule: AutomationRule) => void;
  toggleRule: (id: string) => void;
  deleteRule: (id: string) => void;
  duplicateRule: (id: string) => void;
  simulate: (market: string, outcome: string, price: number) => void;
  settings: (s: Partial<Settings>) => void;
  saveTradeDraft: (id: string, draft: TradeDraft) => void;
  flush: () => Promise<void>;
  group: (name: string, ids: string[], id?: string) => void;
  deleteGroup: (id: string) => void;
  reset: () => void;
  import: (raw: unknown) => void;
  dismissError: () => void;
}
export const useWorkspace = create<Store>((set, get) => {
  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const closingPositions = new Set<string>();
  let pending: State | undefined;
  let flushing = false;
  let flushPromise: Promise<void> | undefined;
  let session = 0;
  let balanceRefresh: Promise<void> | undefined;
  let load: Promise<void> | undefined;
  let mutation = 0;
  let base = workspaceDocument(emptyWorkspace());
  let failures = 0;
  let refreshPromise: Promise<void> | undefined;
  const flush = (): Promise<void> => {
    if (flushPromise) return flushPromise;
    const epoch = session;
    flushPromise = (async () => {
      if (!pending) return;
      flushing = true;
      while (pending && session === epoch) {
        const next = pending;
        const document = workspaceDocument(next);
        pending = undefined;
        try {
          const saved = await saveWorkspace(document, revision);
          if (session !== epoch) return;
          revision = saved;
          base = document;
          failures = 0;
          if (!pending) set({ syncStatus: "saved", error: "" });
        } catch (error) {
          if (session !== epoch) return;
          const local = pending ?? next;
          pending = local;
          failures++;
          if (
            (error as Error & { conflict?: boolean }).conflict &&
            failures <= 3
          ) {
            try {
              const fresh = await fetchWorkspace();
              if (session !== epoch) return;
              pending = rebaseWorkspace(base, pending ?? local, fresh.data);
              revision = fresh.revision;
              base = workspaceDocument(fresh.data);
              set({ data: pending, syncStatus: "saving", error: "" });
              continue;
            } catch {
              /* Keep the unsaved metadata for retry. */
            }
          }
          set({
            syncStatus: "error",
            error: "Изменения ожидают сохранения. " + (error as Error).message,
          });
          if (failures <= 3) {
            clearTimeout(timer);
            timer = setTimeout(
              () => void flush(),
              Math.min(15000, 1500 * 2 ** failures),
            );
          }
          break;
        }
      }
    })().finally(() => {
      if (session !== epoch) return;
      flushing = false;
      flushPromise = undefined;
    });
    return flushPromise;
  };
  const commit = (data: State, message?: string) => {
    if (!get().ready) throw Error("Дождитесь загрузки рабочего пространства.");
    data = {
      ...data,
      markets: preserveLiveMarkets(get().data.markets, data.markets),
    };
    pending = data;
    mutation++;
    set({
      data,
      syncStatus: "saving",
      toast: message && data.settings.notifications ? message : "",
      error: "",
    });
    clearTimeout(timer);
    timer = setTimeout(flush, 600);
  };
  return {
    flush,
    saveTradeDraft(id, draft) {
      const current = get().data;
      const entries = Object.entries({
        ...current.settings.tradeDrafts,
        [id]: draft,
      })
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, 102);
      commit({
        ...current,
        settings: {
          ...current.settings,
          tradeDrafts: Object.fromEntries(entries),
        },
      });
    },
    resetSession() {
      clearWalletSessions();
      clearTradeProgress();
      session++;
      mutation++;
      pending = undefined;
      failures = 0;
      base = workspaceDocument(emptyWorkspace());
      clearTimeout(timer);
      load = undefined;
      balanceRefresh = undefined;
      refreshPromise = undefined;
      flushing = false;
      flushPromise = undefined;
      revision = 0;
      set({
        data: emptyWorkspace(),
        workspaceId: "",
        ready: false,
        syncStatus: "loading",
        error: "",
        toast: "",
      });
    },
    async retrySave() {
      if (get().syncStatus !== "error") return;
      if (pending) {
        failures = 0;
        await flush();
      } else await get().initialize();
    },
    data: emptyWorkspace(),
    workspaceId: "",
    syncStatus: "loading",
    ready: false,
    error: "",
    toast: "",
    async initialize() {
      if (load) return load;
      const epoch = session;
      load = (async () => {
        try {
          const workspace = await fetchWorkspace();
          if (epoch !== session) return;
          revision = workspace.revision;
          base = workspaceDocument(workspace.data);
          set({
            data: workspace.data,
            workspaceId: workspace.id,
            ready: true,
            syncStatus: "saved",
            error: "",
          });
        } catch (error) {
          if (epoch !== session) return;
          set({
            ready: false,
            syncStatus: "error",
            error: (error as Error).message,
          });
        } finally {
          if (epoch === session) load = undefined;
        }
      })();
      return load;
    },
    async refresh() {
      if (refreshPromise) return refreshPromise;
      if (pending || flushing) return;
      const epoch = session;
      const started = mutation;
      refreshPromise = (async () => {
        const workspace = await fetchWorkspace();
        if (
          epoch !== session ||
          pending ||
          flushing ||
          mutation !== started ||
          workspace.revision < revision
        )
          return;
        revision = workspace.revision;
        base = workspaceDocument(workspace.data);
        set({
          data: {
            ...workspace.data,
            markets: preserveLiveMarkets(
              get().data.markets,
              workspace.data.markets,
            ),
            treasury: get().data.treasury,
          },
          workspaceId: workspace.id,
          ready: true,
          syncStatus: "saved",
          error: "",
        });
        clearVerifiedTradeProgress(
          workspace.data.orders.map((order) => order.id),
          workspace.data,
        );
      })().finally(() => {
        if (epoch === session) refreshPromise = undefined;
      });
      return refreshPromise;
    },
    async refreshBalances() {
      if (balanceRefresh) return balanceRefresh;
      const epoch = session;
      balanceRefresh = (async () => {
        const { syncWallet } = await import("./live-wallet");
        const wallets = get().data.wallets.filter((w) => !w.archived);
        let failed = 0;
        for (let index = 0; index < wallets.length; index += 2) {
          if (epoch !== session || document.visibilityState !== "visible")
            break;
          const results = await Promise.allSettled(
            wallets.slice(index, index + 2).map((wallet) => syncWallet(wallet)),
          );
          failed += results.filter((r) => r.status === "rejected").length;
        }
        if (epoch !== session) return;
        await get().refresh();
        if (failed)
          set({
            toast:
              "Часть кошельков не обновлена. Последние подтверждённые данные сохранены.",
          });
      })().finally(() => {
        if (epoch === session) balanceRefresh = undefined;
      });
      return balanceRefresh;
    },
    attachWallet(address, signer, name) {
      if (
        !/^0x[0-9a-fA-F]{40}$/.test(address) ||
        (signer && !/^0x[0-9a-fA-F]{40}$/.test(signer))
      )
        throw Error("Укажите корректный адрес кошелька 0x…");
      const current = get().data;
      if (current.wallets.length >= 100)
        throw Error("В рабочем пространстве уже 100 кошельков.");
      const existing = current.wallets.find(
        (w) => w.tradingWalletAddress.toLowerCase() === address.toLowerCase(),
      );
      if (existing) {
        if (existing.archived)
          throw Error(
            "Восстановите это подключение во вкладке «Удалённые» и подключите MetaMask заново.",
          );
        if (!signer) throw Error("Этот кошелёк уже добавлен.");
        commit(
          {
            ...current,
            wallets: current.wallets.map((w) =>
              w.id === existing.id
                ? {
                    ...w,
                    name: name?.trim().slice(0, 40) || w.name,
                    signerAddress: signer,
                    walletType: "injected",
                    connectionStatus: "Connected",
                    signingMode: "wallet",
                    enabled: true,
                  }
                : w,
            ),
          },
          "Кошелёк подключён для подписи.",
        );
        return;
      }
      const id = uid();
      commit(
        {
          ...current,
          wallets: [
            ...current.wallets,
            {
              id,
              name:
                name?.trim().slice(0, 40) ||
                `Кошелёк ${current.wallets.length + 1}`,
              tradingWalletAddress: address,
              signerAddress: signer ?? "",
              walletType: signer ? "injected" : "watch",
              connectionStatus: signer ? "Connected" : "Watching",
              signingMode: signer ? "wallet" : "none",
              enabled: true,
              cash: 0,
              realized: 0,
              balanceKnown: false,
              color: ["#a991d5", "#719fd0", "#ceab74", "#78a99c"][
                current.wallets.length % 4
              ],
            },
          ],
          selectedWallets: [...current.selectedWallets, id],
        },
        "Кошелёк добавлен.",
      );
      void (async () => {
        await flush();
        if (get().syncStatus !== "saved") return;
        const wallet = get().data.wallets.find((w) => w.id === id);
        if (!wallet) return;
        try {
          const { syncWallet } = await import("./live-wallet");
          await syncWallet(wallet);
        } catch {
          set({
            toast:
              "Кошелёк добавлен. Не удалось обновить баланс — повторите синхронизацию.",
          });
        }
        await get()
          .refresh()
          .catch(() => {});
      })();
    },
    dismissError() {
      set({ error: "" });
    },
    sync() {
      void get().refresh();
    },
    clearToast() {
      set({ toast: "" });
    },
    select(ids) {
      commit({ ...get().data, selectedWallets: ids });
    },
    hideMarket(id) {
      const current = get().data;
      commit(
        {
          ...current,
          hiddenMarkets: [...new Set([...current.hiddenMarkets, id])],
        },
        "Рынок удалён из списка.",
      );
    },
    hideEvent(key) {
      const current = get().data;
      const ids = current.markets
        .filter((market) => eventKey(market) === key)
        .map((market) => market.id);
      commit(
        {
          ...current,
          hiddenMarkets: [...new Set([...current.hiddenMarkets, ...ids])],
        },
        "Событие со всеми рынками удалено из списка.",
      );
    },
    addMarkets(markets, selectedId) {
      const current = get().data;
      const byId = new Map(current.markets.map((m) => [m.id, m]));
      for (const market of markets) byId.set(market.id, market);
      if (byId.size > 100)
        throw Error(
          "В рабочем пространстве уже 100 рынков. Экспортируйте данные и сбросьте пример для нового набора.",
        );
      const incoming = new Set(markets.map((m) => m.id));
      const data = migrate({
        ...current,
        markets: [
          ...markets,
          ...current.markets.filter((m) => !incoming.has(m.id)),
        ],
        hiddenMarkets: current.hiddenMarkets.filter((id) => id !== selectedId),
      });
      data.markets = preserveLiveMarkets(current.markets, data.markets);
      // Background quote enrichment is transient. Persist only an explicit catalog edit.
      if (selectedId) commit(data);
      else set({ data });
    },
    updateQuotes(marketId, updates, winner) {
      const current = get().data;
      const markets = current.markets.map((market) => {
        if (market.id !== marketId || market.source !== "polymarket")
          return market;
        return {
          ...market,
          ...(winner
            ? { status: "Closed" as const, acceptingOrders: false }
            : {}),
          outcomes: market.outcomes.map((outcome) => {
            const quote = updates.find((q) => q.tokenId === outcome.tokenId);
            if (winner)
              return {
                ...outcome,
                price: outcome.tokenId === winner ? 1 : 0,
                bids: [],
                asks: [],
                quoteUpdatedAt: Date.now(),
              };
            if (
              !quote ||
              market.status === "Closed" ||
              quote.time < (outcome.quoteUpdatedAt ?? 0)
            )
              return outcome;
            const price = quote.price ?? outcome.price;
            const time = Math.floor(quote.time / 1000) * 1000;
            const history = [...outcome.history];
            const last = history.at(-1);
            if (!last || time > last.time) history.push({ time, value: price });
            else if (time === last.time)
              history[history.length - 1] = { time, value: price };
            return {
              ...outcome,
              quoteUpdatedAt: quote.time,
              price,
              bids: quote.bids,
              asks: quote.asks,
              history: history.slice(-10000),
            };
          }),
        };
      });
      // Feed updates never touch wallet selections, drafts, orders or financial balances.
      set({ data: { ...current, markets } });
    },
    async execute(request) {
      if (
        tradeProgressSnapshot().some(
          (entry) =>
            !entry.failed &&
            request.allocations.some((a) => a.walletId === entry.walletId),
        )
      )
        throw Error(
          "Предыдущая заявка ещё проверяется. Дождитесь обновления статуса — повторная отправка не нужна.",
        );
      beginTradeProgress(request, get().data);
      try {
        await flush();
        if (get().syncStatus !== "saved")
          throw Error("Сначала сохраните рабочее пространство.");
        const { placeLiveOrders } = await import("./live-wallet");
        const results = await placeLiveOrders(
          get().data,
          request,
          (walletId, message, orderId) =>
            updateTradeProgress(request.id, walletId, message, orderId),
        );
        let readDelayed = false;
        await get()
          .refresh()
          .catch(() => {
            readDelayed = true;
          });
        const accepted = new Set(results.map((r) => r.orderId).filter(Boolean));
        set({
          data: {
            ...get().data,
            orders: get().data.orders.map((o) =>
              accepted.has(o.id) ? { ...o, batchId: request.id } : o,
            ),
          },
          toast: results.some((r) => !r.orderId)
            ? `Принято: ${results.filter((r) => r.orderId).length}. Не отправлено: ${results.filter((r) => !r.orderId).length}. Проверьте результаты по счетам.`
            : readDelayed || results.some((r) => r.error)
              ? "Polymarket принял заявки. Синхронизация задерживается; повторно отправлять их не нужно."
              : "Заявки приняты Polymarket.",
        });
        for (const result of results)
          if (!result.orderId)
            failTradeProgress(
              request.id,
              result.error ?? "Заявка не отправлена",
            );
        return results;
      } catch (error) {
        failTradeProgress(
          request.id,
          error instanceof Error ? error.message : "Отправка не завершена",
        );
        throw error;
      }
    },
    async amend(id, price) {
      if (!Number.isFinite(price) || price <= 0 || price >= 1)
        throw Error("Введите цену от 0 до 1.");
      const current = get().data,
        order = current.orders.find((o) => o.id === id && o.active);
      if (!order) throw Error("Активная заявка не найдена.");
      const { cancelLiveOrders, placeLiveOrders } =
        await import("./live-wallet");
      await cancelLiveOrders(current, [id]);
      await get().refresh();
      await placeLiveOrders(get().data, {
        id: uid(),
        marketId: order.marketId,
        outcomeId: order.outcomeId,
        side: order.side,
        type: "Limit",
        tif: order.tif,
        limitPrice: price,
        maxPrice: order.side === "Buy" ? price : 0.01,
        slippage: 0,
        expires: order.expires,
        allocations: [
          {
            walletId: order.walletId,
            amount:
              order.side === "Buy" ? order.remaining * price : order.remaining,
          },
        ],
      });
      await get().refresh();
    },
    async close(ids, percentage, type, price) {
      if (!Number.isFinite(percentage) || percentage <= 0 || percentage > 100)
        throw Error("Укажите долю закрытия от 1 до 100%.");
      if (ids.some((id) => closingPositions.has(id)))
        throw Error("Продажа уже отправляется. Дождитесь результата.");
      const state = get().data;
      const positions = state.positions.filter(
        (p) => ids.includes(p.id) && tradablePosition(state, p),
      );
      if (!positions.length)
        throw Error(
          "Нет позиций, доступных для продажи. Завершённый рынок можно убрать из списка.",
        );
      const groups = new Map<string, OrderRequest>();
      for (const position of positions) {
        if (pendingOrderReads(position.walletId).length)
          throw Error(
            "Polymarket уже принял предыдущую заявку. Дождитесь обновления её статуса перед новой продажей.",
          );
        const shares =
          Math.floor(sellableShares(state, position) * percentage + 1e-8) / 100;
        if (!shares)
          throw Error(
            "Доли уже зарезервированы в заявках либо остаток меньше 0,01 доли.",
          );
        const key = `${position.marketId}:${position.outcomeId}`;
        const request = groups.get(key) ?? {
          id: uid(),
          marketId: position.marketId,
          outcomeId: position.outcomeId,
          side: "Sell" as const,
          type,
          tif: type === "Market" ? ("FAK" as const) : ("GTC" as const),
          limitPrice: price,
          maxPrice: 0.01,
          slippage: state.settings.slippage,
          allocations: [],
        };
        request.allocations.push({
          walletId: position.walletId,
          amount: shares,
        });
        groups.set(key, request);
      }
      positions.forEach((p) => closingPositions.add(p.id));
      let accepted = 0;
      const failures: string[] = [];
      try {
        for (const request of groups.values()) {
          try {
            const results = await get().execute(request);
            accepted += results.filter((r) => r.orderId).length;
            failures.push(
              ...results
                .filter((r) => !r.orderId)
                .map(
                  (r) =>
                    `${state.wallets.find((w) => w.id === r.walletId)?.name}: ${r.error}`,
                ),
            );
          } catch (error) {
            failures.push((error as Error).message);
          }
        }
      } finally {
        positions.forEach((p) => closingPositions.delete(p.id));
      }
      if (failures.length)
        throw Error(
          `${accepted ? `Принято заявок: ${accepted}. Не отправляйте их повторно. ` : ""}${failures.join(" ")}`,
        );
    },
    async cancel(ids) {
      const { cancelLiveOrders } = await import("./live-wallet");
      try {
        await cancelLiveOrders(get().data, ids);
      } finally {
        await get().refresh();
      }
    },
    async fund() {
      const { transferLive } = await import("./live-wallet");
      await transferLive();
      await get().refresh();
    },
    addWallet() {
      throw Error(
        "Добавьте адрес кошелька или подключите его через расширение браузера.",
      );
    },
    updateWallet(id, name, enabled) {
      if (!name.trim() || name.trim().length > 40)
        throw Error("Use a name between 1 and 40 characters.");
      const s = structuredClone(get().data);
      const w = s.wallets.find((w) => w.id === id)!;
      if (w.archived)
        throw Error("Сначала восстановите удалённое подключение.");
      w.name = name.trim();
      w.enabled = enabled;
      log(s, {
        type: "Wallet Updated",
        walletId: id,
        description: `${w.name} · ${enabled ? "Trading enabled" : "Trading disabled"}`,
        status: "Completed",
      });
      commit(s, "Wallet updated.");
    },
    async removeWallets(ids, restore = false) {
      const epoch = session;
      await flush();
      if (get().syncStatus !== "saved")
        throw Error("Сначала дождитесь сохранения изменений.");
      const addresses = get()
        .data.wallets.filter((w) => ids.includes(w.id))
        .map((w) => w.tradingWalletAddress.toLowerCase());
      const response = await fetch("/api/wallets/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletIds: ids,
          action: restore ? "restore" : "remove",
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      if (epoch !== session) return;
      const sessions = await import("./wallet-sessions");
      for (const address of addresses) {
        sessions.ownerClients.delete(address);
        sessions.tradingClients.delete(address);
        sessions.relayerOwners.delete(address);
        for (const [key, item] of sessions.preparedQueueOrders)
          if (item.wallet === address) sessions.preparedQueueOrders.delete(key);
      }
      sessions.notifyWalletSessions();
      await get().refresh();
      set({
        toast: restore
          ? "Подключение восстановлено. Проверьте владельца и разрешения."
          : "Подключения удалены из активного списка. Восстановление доступно во вкладке «Удалённые».",
      });
    },
    saveRule(rule) {
      const s = structuredClone(get().data);
      if (
        !rule.name.trim() ||
        !rule.wallets.length ||
        !Number.isFinite(rule.amount) ||
        rule.amount <= 0 ||
        !Number.isFinite(rule.threshold)
      )
        throw Error(
          "Add a name, select wallets and use valid trigger and allocation values.",
        );
      const previous = s.rules.find((r) => r.id === rule.id);
      s.rules = s.rules.filter((r) => r.id !== rule.id);
      s.rules.unshift({
        ...rule,
        name: rule.name.trim(),
        history: [
          ...(previous?.history ?? []),
          { time: now(), description: previous ? "Updated" : "Created" },
        ],
      });
      log(s, {
        type: "Automation Created",
        marketId: rule.marketId,
        description: rule.name,
        status: "Completed",
        ref: rule.id,
      });
      if (
        rule.sizing === "Position %" &&
        (rule.amount <= 0 || rule.amount > 100)
      )
        throw Error("Position reduction must be between 1% and 100%.");
      commit(migrate(s), "Automation saved.");
    },
    toggleRule(id) {
      const s = structuredClone(get().data);
      const r = s.rules.find((r) => r.id === id)!;
      if (r.fired)
        throw Error(
          "This rule has already fired. Duplicate it to create a new one-shot rule.",
        );
      r.enabled = !r.enabled;
      r.history.push({
        time: now(),
        description: r.enabled ? "Enabled" : "Paused",
      });
      log(s, {
        type: r.enabled ? "Automation Enabled" : "Automation Paused",
        description: r.name,
        status: r.enabled ? "Enabled" : "Paused",
        ref: id,
      });
      commit(s);
    },
    deleteRule(id) {
      const s = structuredClone(get().data);
      const r = s.rules.find((r) => r.id === id);
      s.rules = s.rules.filter((r) => r.id !== id);
      log(s, {
        type: "Automation Deleted",
        description: r?.name ?? id,
        status: "Completed",
        ref: id,
      });
      commit(s, "Rule deleted.");
    },
    duplicateRule(id) {
      const r = get().data.rules.find((r) => r.id === id)!;
      get().saveRule({
        ...r,
        id: uid(),
        name: `${r.name} copy`,
        enabled: false,
        fired: false,
        created: now(),
        history: [],
      });
    },
    simulate() {
      throw Error("Котировки обновляются только из Polymarket.");
    },
    settings(settings) {
      const s = {
        ...get().data,
        settings: {
          ...get().data.settings,
          ...settings,
          tradeDrafts: get().data.settings.tradeDrafts,
        },
      };
      commit(migrate(s), "Settings saved.");
    },
    group(name, ids, id) {
      if (!name.trim() || !ids.length)
        throw Error("Name the group and select at least one wallet.");
      const s = structuredClone(get().data);
      const group = { id: id ?? uid(), name: name.trim(), wallets: ids };
      s.groups = s.groups.filter((g) => g.id !== group.id);
      s.groups.push(group);
      commit(s, "Wallet group saved.");
    },
    deleteGroup(id) {
      const s = structuredClone(get().data);
      s.groups = s.groups.filter((g) => g.id !== id);
      commit(s, "Group deleted.");
    },
    reset() {
      commit(
        {
          ...emptyWorkspace(),
          wallets: get().data.wallets,
          markets: get().data.markets,
          positions: get().data.positions,
          orders: get().data.orders,
          funding: get().data.funding,
          activity: get().data.activity,
          snapshots: get().data.snapshots,
        },
        "Настройки сброшены.",
      );
    },
    import(raw) {
      const data = migrate(raw);
      if (
        data.wallets.some((w) => w.walletType === "demo") ||
        data.orders.length ||
        data.positions.length ||
        data.funding.length ||
        data.treasury
      )
        throw Error(
          "Импорт финансовых данных недоступен. Добавьте реальные адреса кошельков.",
        );
      commit(data, "Настройки импортированы.");
    },
  };
});
