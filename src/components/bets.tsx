"use client";
import { AccountRefresh } from "./account-refresh";
import { TradeActivity } from "./trade-activity";
export function BetsPage() {
  return (
    <div className="bets-page">
      <AccountRefresh compact />
      <TradeActivity standalone />
    </div>
  );
}
