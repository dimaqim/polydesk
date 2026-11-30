"use client";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { useWorkspace } from "@/domain/store";
import {
  activeTradingSession,
  ownerClients,
  subscribeWalletSessions,
  walletSessionsVersion,
} from "@/domain/wallet-sessions";
import { Button, dateTime, ErrorMessage } from "./ui";

export function AccountRefresh() {
  const wallets = useWorkspace((state) => state.data.wallets);
  useSyncExternalStore(subscribeWalletSessions, walletSessionsVersion, () => 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = wallets.filter((wallet) => !wallet.archived);
  if (!active.length) return null;
  const needsAccess = active.some(
    (wallet) =>
      !ownerClients.has(wallet.tradingWalletAddress.toLowerCase()) &&
      !activeTradingSession(wallet.tradingWalletAddress),
  );
  const last = active.every((wallet) => wallet.syncedAt)
    ? Math.min(...active.map((wallet) => Date.parse(wallet.syncedAt!)))
    : undefined;
  return (
    <div className="account-refresh">
      <div>
        <strong>Данные Polymarket</strong>
        <p>
          {last && Number.isFinite(last)
            ? `Проверены ${dateTime(last)}`
            : "Ожидаем первую проверку балансов и позиций"}
          .
          {needsAccess && (
            <>
              {" "}
              Для полной истории и управления заявками{" "}
              <Link href="/wallets">подключите торговый доступ</Link>.
            </>
          )}
        </p>
        {active.some((wallet) => wallet.syncError) && (
          <p className="negative">
            Часть данных не обновлена. Проверьте доступ к счетам и повторите
            синхронизацию.
          </p>
        )}
        <ErrorMessage>{error}</ErrorMessage>
      </div>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await useWorkspace.getState().refreshBalances();
          } catch (error) {
            setError(
              error instanceof Error
                ? error.message
                : "Не удалось обновить данные.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <RefreshCw size={15} />
        {busy ? "Обновляем…" : "Обновить данные"}
      </Button>
    </div>
  );
}
