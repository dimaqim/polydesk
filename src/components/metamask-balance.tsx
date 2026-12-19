"use client";
import { useWorkspace } from "@/domain/store";
import type { OwnerBalance } from "@/lib/metamask-balances";
import { useCallback, useEffect, useRef, useState } from "react";
import { InfoTip, number } from "./ui";
const recentBalances = new Map<string, OwnerBalance[]>();
export function useMetaMaskBalances() {
  const workspace = useWorkspace((s) => s.workspaceId) ?? "";
  const [balances, setBalances] = useState<OwnerBalance[]>(
      () => recentBalances.get(workspace) ?? [],
    ),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const request = useRef(0);
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      const sequence = ++request.current;
      setLoading(true);
      try {
        const r = await fetch("/api/wallets/metamask-balances", {
          signal,
          cache: "no-store",
        });
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        if (!Array.isArray(data.wallets))
          throw Error("Не удалось проверить балансы MetaMask.");
        if (signal?.aborted || sequence !== request.current) return;
        recentBalances.set(workspace, data.wallets);
        setBalances(data.wallets);
        setError("");
      } catch (e) {
        if (!signal?.aborted && sequence === request.current)
          setError((e as Error).message);
      } finally {
        if (!signal?.aborted && sequence === request.current) setLoading(false);
      }
    },
    [workspace],
  );
  useEffect(() => {
    const a = new AbortController();
    void refresh(a.signal);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh(a.signal);
    }, 60000);
    return () => {
      a.abort();
      clearInterval(timer);
    };
  }, [refresh]);
  return { balances, loading, error, refresh };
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
                    {b.symbol} · {b.network}:{" "}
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
