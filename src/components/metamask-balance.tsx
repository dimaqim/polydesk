"use client";
import { useCallback, useEffect, useState } from "react";
import type { OwnerBalance } from "@/lib/metamask-balances";
import { InfoTip, number } from "./ui";
export function useMetaMaskBalances() {
  const [balances, setBalances] = useState<OwnerBalance[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const r = await fetch("/api/wallets/metamask-balances", {
        signal,
        cache: "no-store",
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error);
      setBalances(data.wallets);
      setError("");
    } catch (e) {
      if (!signal?.aborted) setError((e as Error).message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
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
  if (!entry)
    return (
      <span className="muted">
        {loading ? "Проверяем…" : "—"}
        {error && <InfoTip label="Баланс MetaMask недоступен">{error}</InfoTip>}
      </span>
    );
  const positive = entry.balances.filter(
      (b) => b.amount !== null && b.amount > 0,
    ),
    unknown = entry.balances.filter((b) => b.amount === null);
  return (
    <div className="metamask-balance">
      {positive.length ? (
        positive.map((b) => (
          <span key={b.chainId + b.symbol}>
            <strong>
              {number(b.amount!, 4)} {b.symbol}
            </strong>
            <small>{b.network}</small>
          </span>
        ))
      ) : (
        <span>
          {unknown.length > 0 ? "Баланс уточняется" : "0 USDC / USDC.e"}
        </span>
      )}
      {unknown.length > 0 && (
        <InfoTip label="Не все сети ответили">
          Не удалось проверить:{" "}
          {[...new Set(unknown.map((b) => b.network))].join(", ")}. Эти балансы
          не считаются нулевыми. Проверка повторяется автоматически.
        </InfoTip>
      )}
    </div>
  );
}
