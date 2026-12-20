"use client";
import {
  kyivToday,
  shiftDate,
  statisticBucket,
  statisticSeries,
  summarizeExecutions,
  type StatisticMetric,
  type StatisticRow,
} from "@/domain/execution-statistics";
import { executionSports } from "@/domain/execution-sport";
import { portfolio } from "@/domain/portfolio";
import { useWorkspace } from "@/domain/store";
import { compareWalletNames } from "@/domain/wallet-order";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { FinancialValue } from "./financial-value";
import { SegmentedControl } from "./segmented-control";
import { ActivityChart, SportChart, StatisticCard } from "./statistic-chart";
import {
  Button,
  Input,
  Modal,
  money,
  number,
  Panel,
  SearchBox,
  Select,
} from "./ui";
import { useExecutionHistory } from "./use-venue-executions";

const periods = [
  { value: "today", label: "Сегодня" },
  { value: "yesterday", label: "Вчера" },
  { value: "week", label: "7 дней" },
  { value: "custom", label: "Период" },
] as const;
type Period = (typeof periods)[number]["value"];

function dateLabel(date: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(date));
}

export function Overview() {
  const state = useWorkspace((s) => s.data);
  const current = useMemo(() => portfolio(state), [state]);
  const wallets = useMemo(
    () => state.wallets.toSorted((a, b) => compareWalletNames(a.name, b.name)),
    [state.wallets],
  );
  const balancesKnown = wallets
    .filter((w) => !w.archived)
    .every((w) => w.balanceKnown !== false);
  const [period, setPeriod] = useState<Period>("week");
  const [range, setRange] = useState({ from: "", to: "" });
  const [sport, setSport] = useState("");
  const [wallet, setWallet] = useState("");
  const [side, setSide] = useState("");
  const [metric, setMetric] = useState<StatisticMetric>("turnover");
  const [walletPicker, setWalletPicker] = useState(false);
  const [search, setSearch] = useState("");
  const today = kyivToday();
  const from =
    period === "custom"
      ? range.from
      : shiftDate(
          today,
          period === "yesterday" ? -1 : period === "week" ? -6 : 0,
        );
  const to =
    period === "custom" ? range.to : period === "yesterday" ? from : today;
  const valid =
    !!from &&
    !!to &&
    to <= today &&
    from <= to &&
    (Date.parse(to) - Date.parse(from)) / 86400000 < 3652;
  const bucket = statisticBucket(from, to);
  const params = new URLSearchParams({ from, to, bucket });
  if (sport) params.set("sport", sport);
  if (wallet) params.set("wallet", wallet);
  if (side) params.set("side", side);
  const stats = useExecutionHistory<{
    rows: StatisticRow[];
    importing: boolean;
    limited: boolean;
  }>(valid ? `?${params}` : null);
  const data = stats.data;
  const rows = data?.rows;
  const summary = useMemo(
    () => (rows ? summarizeExecutions(rows, metric) : null),
    [rows, metric],
  );
  const points = useMemo(
    () =>
      rows && valid ? statisticSeries(rows, from, to, bucket, metric) : [],
    [rows, valid, from, to, bucket, metric],
  );
  const selectedWallet = wallets.find((w) => w.id === wallet);
  const walletLabel = selectedWallet
    ? `Кошелёк ${selectedWallet.name}`
    : "Все кошельки";
  const metricLabel = metric === "turnover" ? "Оборот" : "Исполнения";
  const periodLabel = valid
    ? from === to
      ? dateLabel(from)
      : `${dateLabel(from)} — ${dateLabel(to)}`
    : "";
  const coverage = data?.limited
    ? "Polymarket предоставил только часть истории."
    : data?.importing
      ? "История догружается. Итоги могут меняться."
      : "";
  const scope = [
    periodLabel,
    "Киев",
    walletLabel,
    sport
      ? executionSports[sport as keyof typeof executionSports].label
      : "Все виды спорта",
    side === "BUY"
      ? "Покупки"
      : side === "SELL"
        ? "Продажи"
        : "Покупки и продажи",
    coverage,
  ]
    .filter(Boolean)
    .join(" / ");
  const empty = !valid
    ? "Выберите даты в пределах 10 лет"
    : stats.loading
      ? "Загружаем статистику…"
      : !data
        ? "Статистика временно недоступна"
        : !rows?.length
          ? data.importing
            ? "Загружаем историю Polymarket…"
            : "За этот период исполнений нет"
          : undefined;
  const returnBase = current.equity - current.pnl;
  return (
    <div className="overview-dashboard">
      <Panel className="overview-portfolio">
        <div className="overview-capital">
          <h2>Ваш портфель</h2>
          <strong>
            {balancesKnown ? <FinancialValue value={current.equity} /> : "—"}
          </strong>
        </div>
        <dl className="overview-balances">
          <div>
            <dt>Доступно</dt>
            <dd>{balancesKnown ? money(current.available) : "—"}</dd>
          </div>
          <div>
            <dt>В позициях</dt>
            <dd>{money(current.exposure)}</dd>
          </div>
          <div>
            <dt>Результат за всё время</dt>
            <dd className={current.pnl < 0 ? "negative" : "positive"}>
              <FinancialValue value={current.pnl} signed />
            </dd>
            {balancesKnown && returnBase > 0 && (
              <small>
                Доходность {number((current.pnl / returnBase) * 100, 2)}% от{" "}
                {money(returnBase)}
              </small>
            )}
          </div>
        </dl>
        <Link href="/funding" className="button">
          Пополнить <ArrowUpRight size={15} />
        </Link>
      </Panel>

      <section
        className="overview-statistics"
        aria-labelledby="statistics-title"
      >
        <Panel className="stats-toolbar">
          <div className="stats-toolbar-head">
            <h2 id="statistics-title">Статистика торговли</h2>
            <SegmentedControl
              label="Показатель графиков"
              value={metric}
              onChange={setMetric}
              options={[
                { value: "turnover", label: "Оборот" },
                { value: "executions", label: "Исполнения" },
              ]}
            />
          </div>
          <div className="stats-filters">
            <SegmentedControl
              label="Период статистики"
              value={period}
              onChange={(value) => {
                if (value === "custom" && !range.from)
                  setRange({ from: from || today, to: to || today });
                setPeriod(value);
              }}
              options={[...periods]}
            />
            <Select
              aria-label="Вид спорта"
              value={sport}
              onChange={(e) => setSport(e.target.value)}
            >
              <option value="">Все виды спорта</option>
              {Object.entries(executionSports).map(([value, item]) => (
                <option value={value} key={value}>
                  {item.label}
                </option>
              ))}
            </Select>
            <Button
              className="input styled-select-trigger stats-wallet-filter"
              aria-haspopup="dialog"
              title={walletLabel}
              onClick={() => {
                setSearch("");
                setWalletPicker(true);
              }}
            >
              <span>{walletLabel}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </Button>
            <Select
              aria-label="Сторона сделки"
              value={side}
              onChange={(e) => setSide(e.target.value)}
            >
              <option value="">Покупки и продажи</option>
              <option value="BUY">Только покупки</option>
              <option value="SELL">Только продажи</option>
            </Select>
          </div>
          {period === "custom" && (
            <div className="stats-custom">
              <label>
                С{" "}
                <Input
                  type="date"
                  aria-label="Дата начала"
                  value={range.from}
                  max={today}
                  onChange={(e) => setRange({ ...range, from: e.target.value })}
                />
              </label>
              <label>
                По{" "}
                <Input
                  type="date"
                  aria-label="Дата окончания"
                  value={range.to}
                  max={today}
                  onChange={(e) => setRange({ ...range, to: e.target.value })}
                />
              </label>
            </div>
          )}
          <div className="stats-period-note">
            <span>
              {periodLabel}
              {valid && <span className="stats-timezone">время Киева</span>}
            </span>
            {summary && (
              <span>
                Оборот <b>{money(summary.turnover)}</b> / Исполнений{" "}
                <b>{number(summary.executions, 0)}</b>
              </span>
            )}
          </div>
        </Panel>
        {(stats.warning || coverage) && (
          <p className="stats-coverage" role="status">
            {stats.warning || coverage}
          </p>
        )}
        <div className="stats-grid">
          <StatisticCard
            title="Динамика"
            subtitle={`${metricLabel} ${bucket === "hour" ? "по часам" : bucket === "day" ? "по дням" : bucket === "week" ? "по неделям" : "по месяцам"}`}
            scope={scope}
            empty={empty}
          >
            <ActivityChart points={points} metric={metric} bucket={bucket} />
          </StatisticCard>
          <StatisticCard
            title="Виды спорта"
            subtitle={`${metricLabel} покупок и продаж`}
            scope={scope}
            empty={empty}
          >
            <SportChart sports={summary?.sports ?? []} metric={metric} />
          </StatisticCard>
        </div>
        <p className="stats-definition">
          Оборот — сумма исполнений до комиссий. Одну заявку могут исполнить
          несколькими частями.
        </p>
      </section>
      <Modal
        open={walletPicker}
        onClose={() => setWalletPicker(false)}
        title="Кошелёк для статистики"
      >
        <SearchBox
          value={search}
          onChange={setSearch}
          placeholder="Номер или название кошелька"
        />
        <div className="stats-wallet-options" aria-label="Доступные кошельки">
          <Button
            aria-pressed={!wallet}
            onClick={() => {
              setWallet("");
              setWalletPicker(false);
            }}
          >
            Все кошельки
          </Button>
          {wallets
            .filter((w) =>
              w.name.toLowerCase().includes(search.trim().toLowerCase()),
            )
            .map((w) => (
              <Button
                key={w.id}
                aria-pressed={wallet === w.id}
                onClick={() => {
                  setWallet(w.id);
                  setWalletPicker(false);
                }}
              >
                {w.name}
                {w.archived ? " (архив)" : ""}
              </Button>
            ))}
          {search &&
            !wallets.some((w) =>
              w.name.toLowerCase().includes(search.trim().toLowerCase()),
            ) && <p>Совпадений нет</p>}
        </div>
      </Modal>
    </div>
  );
}
