"use client";
import { useWorkspace } from "@/domain/store";
import type { OwnerBalance } from "@/lib/metamask-balances";
import { useCallback, useEffect, useRef, useState } from "react";
import { InfoTip, number } from "./ui";
const recentBalances = new Map<string, OwnerBalance[]>();
export function useMetaMaskBalances() {
  const workspace = useWorkspace((s) => s.workspaceId) ?? "";
  // Identity only: quote and balance updates must not restart owner-network reads.
  const owners = useWorkspace((s) =>
    JSON.stringify(
      s.data.wallets
        .filter((wallet) => !wallet.archived)
        .map((wallet) => [wallet.id, wallet.signerAddress.toLowerCase()])
        .sort(),
    ),
  );
  const [state, setState] = useState(() => ({
    workspace,
    balances: recentBalances.get(workspace) ?? [],
    loading: true,
    error: "",
  }));
  const request = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      activeRequest.current?.abort();
      const controller = new AbortController();
      activeRequest.current = controller;
      const sequence = ++request.current;
      const boundedSignal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(35000),
        ...(signal ? [signal] : []),
      ]);
      setState((previous) => ({
        workspace,
        balances:
          previous.workspace === workspace
            ? previous.balances
            : (recentBalances.get(workspace) ?? []),
        loading: true,
        error: "",
      }));
      if (!workspace) {
        setState({ workspace, balances: [], loading: false, error: "" });
        return;
      }
      try {
        const r = await fetch("/api/wallets/metamask-balances", {
          signal: boundedSignal,
          cache: "no-store",
        });
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        if (!Array.isArray(data.wallets))
          throw Error("Не удалось проверить балансы MetaMask.");
        if (boundedSignal.aborted || sequence !== request.current) return;
        const identities = new Map<string, string>(JSON.parse(owners));
        const balances = (data.wallets as OwnerBalance[]).filter(
          (entry) =>
            identities.get(entry.walletId) === entry.address.toLowerCase(),
        );
        recentBalances.set(workspace, balances);
        if (recentBalances.size > 10)
          recentBalances.delete(recentBalances.keys().next().value!);
        setState({
          workspace,
          balances: data.wallets,
          loading: false,
          error: "",
        });
      } catch (e) {
        if (
          !signal?.aborted &&
          !controller.signal.aborted &&
          sequence === request.current
        )
          setState((previous) => ({
            ...previous,
            loading: false,
            error: boundedSignal.aborted
              ? "Сети не ответили вовремя. Повторим проверку автоматически."
              : (e as Error).message,
          }));
      } finally {
        if (sequence === request.current) activeRequest.current = null;
      }
    },
    [workspace, owners],
  );
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible")
        void refresh(controller.signal);
    }, 60000);
    return () => {
      controller.abort();
      activeRequest.current?.abort();
      clearInterval(timer);
    };
  }, [refresh]);
  // Do not expose a previous workspace or an old signer while effects catch up.
  const current = state.workspace === workspace ? state : undefined;
  const identities = new Map<string, string>(JSON.parse(owners));
  const balances = (
    current?.balances ??
    recentBalances.get(workspace) ??
    []
  ).filter(
    (entry) => identities.get(entry.walletId) === entry.address.toLowerCase(),
  );
  return {
    balances,
    loading: current?.loading ?? true,
    error: current?.error ?? "",
    refresh,
  };
}
export function MetaMaskBalance({
  entry,
  loading,
  error,
}: {
  entry?: OwnerBalance;
  loading: boolean;
  error: string;
}) {
  const positive =
    entry?.balances
      .filter((b) => b.amount !== null && b.amount > 0)
      .sort((a, b) => b.amount! - a.amount!) ?? [];
  const unknown = entry?.balances.filter((b) => b.amount === null) ?? [];
  const primary = positive[0];
  return (
    <div className="metamask-balance" aria-busy={loading}>
      <span className="metamask-primary">
        <strong>
          {primary
            ? `${number(primary.amount!, 4)} ${primary.symbol}`
            : entry && !unknown.length
              ? "0 USDC"
              : "—"}
        </strong>
        <small>
          {(!!error || unknown.length > 0 || positive.length > 1) && (
            <InfoTip label="Балансы MetaMask по сетям">
              <div className="metamask-balance-details">
                {entry?.balances.map((b) => (
                  <div key={b.chainId + b.symbol}>
                    {b.symbol} ({b.network}):{" "}
                    {b.amount === null
                      ? "не удалось проверить"
                      : number(b.amount, 4)}
                  </div>
                ))}
                {error && <div>{error}</div>}
              </div>
            </InfoTip>
          )}
          <span>
            {primary?.network ??
              (entry && !unknown.length
                ? "Нет средств"
                : loading
                  ? "Проверяем"
                  : "Нет данных")}
          </span>
        </small>
      </span>
    </div>
  );
}
