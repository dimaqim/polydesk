"use client";
import type { ReactNode } from "react";
import { SegmentedControl } from "./segmented-control";
export function ChoiceField({
  label,
  children,
  className = "",
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`field ${className}`}>
      <span>{label}</span>
      {children}
    </div>
  );
}
export function TradeChoices<T extends string>({
  label,
  value,
  options,
  onChange,
  tone = "neutral",
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
  tone?: "neutral" | "buy" | "sell";
}) {
  return (
    <SegmentedControl
      label={label}
      value={value}
      options={options}
      onChange={onChange}
      radio
      className={`trade-choices tone-${tone}`}
    />
  );
}
