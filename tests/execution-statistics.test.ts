import { expect, it } from "vitest";
import {
  statisticBucket,
  statisticSeries,
  summarizeExecutions,
  type StatisticRow,
} from "../src/domain/execution-statistics";
import { compareWalletNames } from "../src/domain/wallet-order";
import { executionMatchTitle } from "../src/domain/execution-sport";

it("sorts numbered wallets naturally, including prefixed names", () => {
  expect(
    ["20", "10 — Паша", "3", "7 Slavik", "1", "2. Боба", "Новый"].sort(
      compareWalletNames,
    ),
  ).toEqual(["1", "2. Боба", "3", "7 Slavik", "10 — Паша", "20", "Новый"]);
});
it("preserves zero-activity days and uses the included last day", () => {
  const rows: StatisticRow[] = [
    {
      bucket: "2026-12-19T00:00",
      sport: "cs2",
      side: "BUY",
      turnover: 32,
      executions: 2,
    },
    {
      bucket: "2026-12-21T00:00",
      sport: "dota",
      side: "SELL",
      turnover: 12,
      executions: 1,
    },
  ];
  expect(
    statisticSeries(rows, "2026-12-19", "2026-12-21", "day", "turnover").map(
      (p) => p.value,
    ),
  ).toEqual([32, 0, 12]);
  expect(summarizeExecutions(rows, "executions")).toMatchObject({
    turnover: 44,
    executions: 3,
    sports: [
      { sport: "cs2", buy: 2, sell: 0 },
      { sport: "dota", buy: 0, sell: 1 },
    ],
  });
  expect(statisticBucket("2026-12-19", "2026-12-19")).toBe("hour");
});
it("removes venue tournament suffixes without removing either team", () => {
  expect(
    executionMatchTitle("Counter-Strike: Alpha vs Beta (BO3) - Tournament"),
  ).toBe("Alpha — Beta");
  expect(executionMatchTitle("Dota 2: Team One vs. Team Two")).toBe(
    "Team One — Team Two",
  );
});
