"use client";
import { useState, useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { useWorkspace } from "@/domain/store";
import {
  activeTradingSession,
  ownerClients,
  subscribeWalletSessions,
  walletSessionsVersion,
} from "@/domain/wallet-sessions";
import { Button, dateTime, ErrorMessage, InfoTip } from "./ui";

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
        <span className="account-refresh-time">
          {last && Number.isFinite(last)
            ? dateTime(last)
            : "Ещё не обновлялись"}
        </span>
        <InfoTip label="Синхронизация с Polymarket">
          Баланс и позиции проверяются по данным Polymarket.
          {needsAccess
            ? " Для управления заявками включите торговый доступ в кошельке."
            : " Доступ к выбранным счетам включён."}
        </InfoTip>
        {active.some((wallet) => wallet.syncError) && (
          <p className="sync-warning">
            Не удалось обновить:{" "}
            {active
              .filter((wallet) => wallet.syncError)
              .map((wallet) => wallet.name)
              .join(", ")}
            . Показаны последние проверенные данные.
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
