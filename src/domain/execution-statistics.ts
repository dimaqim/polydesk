import { executionSports, type ExecutionSport } from "./execution-sport";

export type StatisticBucket = "hour" | "day" | "week" | "month";
export type StatisticMetric = "turnover" | "executions";
export type StatisticRow = {
  bucket: string;
  sport: ExecutionSport;
  side: "BUY" | "SELL";
  executions: number;
  turnover: number;
};

const dayMs = 86400000;
export const kyivToday = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Kyiv" }).format(
    new Date(),
  );
export const shiftDate = (date: string, days: number) =>
  new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
export function statisticBucket(from: string, to: string): StatisticBucket {
  const days = (Date.parse(to) - Date.parse(from)) / dayMs + 1;
  return days === 1
    ? "hour"
    : days <= 90
      ? "day"
      : days <= 365
        ? "week"
        : "month";
}

export function statisticSeries(
  rows: StatisticRow[],
  from: string,
  to: string,
  bucket: StatisticBucket,
  metric: StatisticMetric,
) {
  const start = new Date(from);
  if (bucket === "week")
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  if (bucket === "month") start.setUTCDate(1);
  const end = Date.parse(to) + dayMs;
  const sums = new Map<string, number>();
  for (const row of rows)
    sums.set(row.bucket, (sums.get(row.bucket) ?? 0) + Number(row[metric]));
  const points = [];
  for (const time = new Date(start); time.getTime() < end;) {
    const key = time.toISOString().slice(0, 16);
    points.push({ key, value: sums.get(key) ?? 0 });
    if (bucket === "month") time.setUTCMonth(time.getUTCMonth() + 1);
    else
      time.setUTCHours(
        time.getUTCHours() +
          (bucket === "hour" ? 1 : bucket === "week" ? 168 : 24),
      );
  }
  return points;
}

export function summarizeExecutions(
  rows: StatisticRow[],
  metric: StatisticMetric,
) {
  const sports = Object.entries(executionSports).map(([sport, { label }]) => ({
    label,
    sport,
    buy: 0,
    sell: 0,
  }));
  let turnover = 0,
    executions = 0;
  for (const row of rows) {
    turnover += Number(row.turnover);
    executions += Number(row.executions);
    const sport = sports.find((item) => item.sport === row.sport);
    if (sport)
      sport[row.side === "BUY" ? "buy" : "sell"] += Number(row[metric]);
  }
  return {
    turnover,
    executions,
    sports: sports
      .filter((s) => s.buy + s.sell > 0)
      .sort((a, b) => b.buy + b.sell - (a.buy + a.sell)),
  };
}
