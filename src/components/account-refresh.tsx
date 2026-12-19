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

export function AccountRefresh({ compact = false }: { compact?: boolean }) {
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
    <div
      className={`account-refresh ${compact ? "account-refresh-compact" : ""}`}
    >
      <div>
        <strong>{compact ? "Polymarket" : "Данные Polymarket"}</strong>
        <span className="account-refresh-time">
          {last && Number.isFinite(last)
            ? compact
              ? new Intl.DateTimeFormat("ru", {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                }).format(last)
              : dateTime(last)
            : compact
              ? "Ожидаем данные"
              : "Ещё не обновлялись"}
        </span>
        {!compact && (
          <InfoTip label="Синхронизация с Polymarket">
            Баланс и позиции проверяются по данным Polymarket.
            {needsAccess
              ? " Для управления заявками включите торговый доступ в кошельке."
              : " Доступ к выбранным счетам включён."}
          </InfoTip>
        )}
        {active.some((wallet) => wallet.syncError) &&
          (compact ? (
            <span
              className="sync-warning"
              role="status"
              title={`Не удалось обновить: ${active
                .filter((w) => w.syncError)
                .map((w) => w.name)
                .join(", ")}. Показаны последние проверенные данные.`}
            >
              Не обновлено: {active.filter((w) => w.syncError).length}
            </span>
          ) : (
            <p className="sync-warning">
              Не удалось обновить:{" "}
              {active
                .filter((wallet) => wallet.syncError)
                .map((wallet) => wallet.name)
                .join(", ")}
              . Показаны последние проверенные данные.
            </p>
          ))}
        <ErrorMessage>{error}</ErrorMessage>
      </div>
      <Button
        disabled={busy}
        aria-label="Обновить данные Polymarket"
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
        <RefreshCw
          size={15}
          className={busy ? "progress-spinner" : undefined}
        />
        {!compact && (busy ? "Обновляем…" : "Обновить данные")}
      </Button>
    </div>
  );
}
