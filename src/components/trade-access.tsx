"use client";
import type { Wallet } from "@/domain/types";
import {
  activeTradingSession,
  subscribeWalletSessions,
  tradingClients,
  walletSessionsVersion,
} from "@/domain/wallet-sessions";
import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { InfoTip } from "./ui";

export function TradeAccess({ wallets }: { wallets: Wallet[] }) {
  const version = useSyncExternalStore(
    subscribeWalletSessions,
    walletSessionsVersion,
    () => 0,
  );
  const [time, setTime] = useState(() => Date.now());
  useEffect(() => {
    const expiry = Math.min(
      ...wallets
        .map(
          (wallet) =>
            (tradingClients.get(wallet.tradingWalletAddress.toLowerCase())
              ?.session.validUntil ?? 0) *
              1000 -
            30000,
        )
        .filter((value) => value > Date.now()),
    );
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(
      () => setTime(Date.now()),
      Math.min(expiry - Date.now() + 10, 2147483647),
    );
    return () => clearTimeout(timer);
  }, [wallets, version, time]);
  if (!wallets.length) return null;
  const ready = wallets.filter((wallet) =>
    activeTradingSession(wallet.tradingWalletAddress),
  ).length;
  const all = ready === wallets.length;
  return (
    <div className={`trade-access ${all ? "ready" : ""}`}>
      <div className="trade-access-heading">
        <KeyRound size={16} aria-hidden="true" />
        <strong>
          {all ? "Торговый доступ готов" : "Нужен торговый доступ"}
        </strong>
        <span>
          {ready}/{wallets.length}
        </span>
      </div>
      <InfoTip label="Как работает торговый доступ">
        {all
          ? "Сессии всех выбранных счетов подключены. Сохранённый торговый доступ восстанавливается после входа на другом компьютере, без расширения MetaMask. Подписи заявок выполняются в этой вкладке. Пополнение и вывод подтверждает владелец кошелька."
          : "Включите постоянный торговый доступ для каждого выбранного Deposit Wallet в «Схеме счетов». Он восстановится после входа. Safe/Proxy не поддерживают этот режим. Без сессии заявка не отправляется и MetaMask не открывается автоматически."}
      </InfoTip>
      <Link href="/accounts">{all ? "Настройки" : "Подключить"} →</Link>
    </div>
  );
}
