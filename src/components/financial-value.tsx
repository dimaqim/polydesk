"use client";
import { CounterText } from "./counter-text";
import { memo } from "react";
const formats = new Map<string, Intl.NumberFormat>();
function formatMoney(value: number, decimals: number, signed: boolean) {
  const key = `${decimals}:${signed}`;
  let formatter = formats.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      signDisplay: signed ? "exceptZero" : "auto",
    });
    formats.set(key, formatter);
  }
  return formatter.format(value);
}
export const FinancialValue = memo(function FinancialValue({
  value,
  signed = false,
  decimals = 2,
}: {
  value: number;
  signed?: boolean;
  decimals?: number;
}) {
  return <CounterText>{formatMoney(value, decimals, signed)}</CounterText>;
});
