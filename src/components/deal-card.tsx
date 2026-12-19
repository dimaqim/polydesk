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
export function DealLane({
  title,
  count,
  children,
  className = "",
}: {
  title: string;
  count?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`deal-lane ${className}`} aria-label={title}>
      <header className="deal-lane-heading">
        <h3>{title}</h3>
        {count !== undefined && <span className="deal-count">{count}</span>}
      </header>
      <div className="deal-lane-body">{children}</div>
    </section>
  );
}
