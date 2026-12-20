"use client";
import type { ReactNode } from "react";
import { SegmentedControl } from "./segmented-control";
export function ChoiceField({
  label,
  children,
  className = "",
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`field ${className}`}>
      <span className="choice-field-label">{label}</span>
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
