"use client";
import { useWorkspace } from "@/domain/store";
import type { VenueExecution } from "@/domain/venue-execution";
import { useEffect, useState } from "react";

/** Read-only venue history stays subscribed even when its table tab is not selected. */
export function useVenueExecutions(eventSlug?: string) {
  const workspaceId = useWorkspace((s) => s.workspaceId);
  const key = useWorkspace((s) =>
    s.data.wallets
      .filter((w) => !w.archived)
      .map((w) => w.id)
      .join("|"),
  );
  const [state, setState] = useState<{
    workspaceId: string;
    trades: VenueExecution[];
    warning: string;
    loading: boolean;
  }>({ workspaceId: "", trades: [], warning: "", loading: true });
  useEffect(() => {
    if (!workspaceId || !key) return;
    let active = true,
      busy = false;
    const controller = new AbortController();
    async function read() {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const r = await fetch("/api/wallets/executions", {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await r.json();
        if (!r.ok) throw Error();
        if (active)
          setState((old) => ({
            workspaceId,
            trades: [
              ...new Map(
                [
                  ...(old.workspaceId === workspaceId
                    ? old.trades.filter((t) =>
                        body.unavailableWalletIds?.includes(t.walletId),
                      )
                    : []),
                  ...body.trades,
                ].map((t: VenueExecution) => [t.id, t]),
              ).values(),
            ].sort((a, b) => b.time - a.time),
            loading: false,
            warning: body.unavailable?.length
              ? `История временно недоступна: ${body.unavailable.join(", ")}. Показаны последние подтверждённые данные.`
              : "",
          }));
      } catch {
        if (active)
          setState((old) => ({
            ...old,
            trades: old.workspaceId === workspaceId ? old.trades : [],
            workspaceId,
            loading: false,
            warning:
              "История исполнений временно недоступна. Повторяем проверку.",
          }));
      } finally {
        busy = false;
      }
    }
    void read();
    const foreground = () => {
      if (document.visibilityState === "visible") void read();
    };
    document.addEventListener("visibilitychange", foreground);
    const timer = setInterval(() => void read(), 5000);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", foreground);
      controller.abort();
    };
  }, [workspaceId, key]);
  const current = state.workspaceId === workspaceId;
  return {
    trades:
      key && current
        ? state.trades
            .filter((t) => !eventSlug || t.eventSlug === eventSlug)
            .slice(0, 50)
        : [],
    loading: !!key && (!current || state.loading),
    warning: key && current ? state.warning : "",
  };
}
