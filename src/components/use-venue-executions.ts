"use client";
import { useWorkspace } from "@/domain/store";
import type { VenueExecution } from "@/domain/venue-execution";
import { useEffect, useState } from "react";

const endpoint = "/api/wallets/executions";
const historyChanged = "polydesk-execution-history";

export function startExecutionHistory(workspaceId: string) {
  const controller = new AbortController();
  let busy = false;
  let last = 0;
  let warning = "";
  async function sync() {
    const state = useWorkspace.getState();
    const viewingTrades = /^\/(trade|positions|orders)(?:\/|$)/.test(
      window.location.pathname,
    );
    if (
      controller.signal.aborted ||
      busy ||
      Date.now() - last < (viewingTrades ? 7500 : 20000) ||
      document.visibilityState !== "visible" ||
      state.workspaceId !== workspaceId ||
      !state.data.wallets.some((w) => !w.archived)
    )
      return;
    busy = true;
    last = Date.now();
    let changed = false;
    let nextWarning = "";
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(55000),
        ]),
      });
      if (!response.ok) throw Error();
      const body = await response.json();
      changed = body.changed === true;
      if (body.unavailable?.length)
        nextWarning = `Не всю историю удалось обновить: ${body.unavailable.join(", ")}. Повторяем синхронизацию.`;
    } catch {
      nextWarning = "История пока не обновилась. Повторяем синхронизацию.";
    } finally {
      busy = false;
    }
    if (!controller.signal.aborted && (changed || nextWarning !== warning)) {
      warning = nextWarning;
      window.dispatchEvent(
        new CustomEvent(historyChanged, { detail: warning }),
      );
    }
  }
  void sync();
  const timer = setInterval(() => void sync(), 4000);
  document.addEventListener("visibilitychange", sync);
  return () => {
    controller.abort();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", sync);
  };
}

export function useExecutionHistory<T>(params: string | null = "") {
  const workspaceId = useWorkspace((s) => s.workspaceId);
  const key = `${workspaceId}:${params}`;
  const [state, setState] = useState<{
    key: string;
    data?: T;
    warning: string;
    loading: boolean;
  }>({ key: "", warning: "", loading: true });
  useEffect(() => {
    if (!workspaceId || params === null) return;
    const controller = new AbortController();
    let pending = false;
    let queued = false;
    let warning = "";
    async function read() {
      if (controller.signal.aborted) return;
      if (pending) {
        queued = true;
        return;
      }
      pending = true;
      try {
        const response = await fetch(endpoint + params, {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(12000),
          ]),
        });
        if (!response.ok) throw Error();
        const data: T = await response.json();
        if (!controller.signal.aborted)
          setState({ key, data, warning, loading: false });
      } catch {
        if (!controller.signal.aborted)
          setState((old) => ({
            key,
            data: old.key === key ? old.data : undefined,
            warning: "История исполнений временно недоступна.",
            loading: false,
          }));
      } finally {
        pending = false;
        if (queued) {
          queued = false;
          void read();
        }
      }
    }
    const update = (event: Event) => {
      warning = (event as CustomEvent<string>).detail;
      void read();
    };
    const foreground = () => {
      if (document.visibilityState === "visible") void read();
    };
    void read();
    window.addEventListener(historyChanged, update);
    document.addEventListener("visibilitychange", foreground);
    const timer = setInterval(foreground, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener(historyChanged, update);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [workspaceId, params, key]);
  return state.key === key
    ? state
    : {
        data: undefined,
        warning: "",
        loading: !!workspaceId && params !== null,
      };
}

export function useVenueExecutions(eventSlug?: string) {
  const state = useExecutionHistory<{
    trades: VenueExecution[];
    unavailable?: string[];
  }>(eventSlug ? `?event=${encodeURIComponent(eventSlug)}` : "");
  const trades = (state.data?.trades ?? []).filter(
    (t) => !eventSlug || t.eventSlug === eventSlug,
  );
  return {
    trades,
    loading: state.loading,
    warning:
      state.warning ||
      (state.data?.unavailable?.length
        ? "История временно недоступна для части счетов."
        : ""),
  };
}
