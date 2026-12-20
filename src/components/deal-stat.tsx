import type { ReactNode } from "react";

export function DealStat({
  label,
  children,
  tone,
}: {
  label: string;
  children: ReactNode;
  tone?: string;
}) {
  return (
    <div className="deal-stat">
      <dt>{label}</dt>
      <dd className={tone}>{children}</dd>
    </div>
  );
}
