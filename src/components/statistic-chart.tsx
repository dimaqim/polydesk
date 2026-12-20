import { scaleLinear } from "@visx/scale";
import { AreaClosed, LinePath } from "@visx/shape";
import { Check, Copy } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
import { copyStatistic } from "./copy-statistic";
import { IconButton, money, number, Panel } from "./ui";
import type {
  StatisticBucket,
  StatisticMetric,
} from "@/domain/execution-statistics";

const width = 640;
const height = 220;
const blue = "#3159d3";
const paleBlue = "#aabcf3";
const muted = "#505d70";
const ink = "#202736";
const grid = "#e3e8f1";
const chartFont = "system-ui, sans-serif";

function statisticValue(value: number, metric: StatisticMetric) {
  return metric === "turnover" ? money(value) : number(value, 0);
}

function compact(value: number, metric: StatisticMetric) {
  if (Math.abs(value) < 1000) return statisticValue(value, metric);
  return new Intl.NumberFormat("ru-RU", {
    notation: "compact",
    maximumFractionDigits: 1,
    ...(metric === "turnover" ? { style: "currency", currency: "USD" } : {}),
  }).format(value);
}

function axisDate(key: string, bucket: StatisticBucket) {
  const date = new Date(`${key}:00Z`);
  if (bucket === "hour") return key.slice(11);
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "UTC",
    ...(bucket === "month"
      ? { month: "short", year: "2-digit" }
      : { day: "numeric", month: "short" }),
  }).format(date);
}

export function ActivityChart({
  points,
  metric,
  bucket,
}: {
  points: { key: string; value: number }[];
  metric: StatisticMetric;
  bucket: StatisticBucket;
}) {
  const id = useId();
  const [selected, setSelected] = useState<number | null>(null);
  const x = scaleLinear({
    domain: [0, Math.max(1, points.length - 1)],
    range: [84, 610],
  });
  const y = scaleLinear({
    domain: [
      0,
      Math.max(
        metric === "executions" ? 4 : 0.04,
        ...points.map((p) => p.value),
      ),
    ],
    nice: true,
    range: [184, 18],
  });
  const active = selected === null ? undefined : points[selected];
  const xLabels = [
    ...new Set([0, Math.round((points.length - 1) / 2), points.length - 1]),
  ];
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Динамика исполнений"
      fontFamily={chartFont}
    >
      <defs>
        <linearGradient id={id} x2="0%" y2="100%">
          <stop stopColor={blue} stopOpacity=".18" />
          <stop offset="1" stopColor={blue} stopOpacity=".01" />
        </linearGradient>
      </defs>
      {y
        .ticks(4)
        .filter((v) => metric !== "executions" || Number.isInteger(v))
        .map((v) => (
          <g key={v}>
            <line x1={84} x2={610} y1={y(v)} y2={y(v)} stroke={grid} />
            <text
              x={72}
              y={y(v)}
              textAnchor="end"
              dominantBaseline="middle"
              fill={muted}
              fontSize="13"
            >
              {compact(v, metric)}
            </text>
          </g>
        ))}
      <AreaClosed
        data={points}
        x={(_, i) => x(i)}
        y={(v) => y(v.value)}
        yScale={y}
        fill={`url(#${id})`}
      />
      <LinePath
        data={points}
        x={(_, i) => x(i)}
        y={(v) => y(v.value)}
        stroke={blue}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      {points.length === 1 && (
        <circle cx={x(0)} cy={y(points[0].value)} r={4} fill={blue} />
      )}
      {xLabels
        .filter((i) => points[i])
        .map((i) => (
          <text
            key={i}
            x={x(i)}
            y={211}
            fill={muted}
            fontSize="13"
            textAnchor={
              i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"
            }
          >
            {axisDate(points[i].key, bucket)}
          </text>
        ))}
      {active && selected !== null && (
        <g data-interactive="" pointerEvents="none">
          <line
            x1={x(selected)}
            x2={x(selected)}
            y1={18}
            y2={184}
            stroke={paleBlue}
          />
          <circle cx={x(selected)} cy={y(active.value)} r={4} fill={blue} />
          <rect
            x={Math.min(462, Math.max(86, x(selected) - 70))}
            y={20}
            width={146}
            height={28}
            fill="#fff"
            stroke={grid}
            rx={5}
          />
          <text
            x={Math.min(535, Math.max(159, x(selected) + 3))}
            y={38}
            fill={ink}
            fontSize="12"
            textAnchor="middle"
          >
            {axisDate(active.key, bucket)} /{" "}
            {statisticValue(active.value, metric)}
          </text>
        </g>
      )}
      <rect
        x={84}
        y={14}
        width={526}
        height={175}
        fill="transparent"
        data-interactive=""
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setSelected(
            Math.max(
              0,
              Math.min(
                points.length - 1,
                Math.round(
                  ((e.clientX - r.left) / r.width) * (points.length - 1),
                ),
              ),
            ),
          );
        }}
        onPointerLeave={() => setSelected(null)}
      />
    </svg>
  );
}

export function SportChart({
  sports,
  metric,
}: {
  sports: { label: string; sport: string; buy: number; sell: number }[];
  metric: StatisticMetric;
}) {
  const max = Math.max(1, ...sports.map((s) => s.buy + s.sell));
  const scale = scaleLinear({ domain: [0, max], range: [0, 397] });
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Покупки и продажи по видам спорта"
      fontFamily={chartFont}
    >
      {sports.map((s, i) => {
        const y = 26 + i * 53;
        const buy = scale(s.buy),
          sell = scale(s.sell);
        return (
          <g key={s.sport}>
            <text x={4} y={y + 4} fill={ink} fontSize="15">
              {s.label}
            </text>
            <text
              x={632}
              y={y + 4}
              fill={ink}
              fontSize="15"
              fontWeight="600"
              textAnchor="end"
            >
              {statisticValue(s.buy + s.sell, metric)}
            </text>
            <rect
              x={4}
              y={y + 12}
              width={632}
              height={9}
              rx={3}
              fill="#eef2f9"
            />
            <svg
              x={4}
              y={y + 12}
              width={632}
              height={9}
              viewBox="0 0 397 9"
              preserveAspectRatio="none"
            >
              <rect width={buy} height={9} fill={blue}>
                <title>Покупки: {statisticValue(s.buy, metric)}</title>
              </rect>
              <rect x={buy} width={sell} height={9} fill={paleBlue}>
                <title>Продажи: {statisticValue(s.sell, metric)}</title>
              </rect>
            </svg>
          </g>
        );
      })}
      <rect x={4} y={199} width={10} height={10} rx={2} fill={blue} />
      <text x={21} y={208} fill={muted} fontSize="13">
        Покупки
      </text>
      <rect x={108} y={199} width={10} height={10} rx={2} fill={paleBlue} />
      <text x={125} y={208} fill={muted} fontSize="13">
        Продажи
      </text>
    </svg>
  );
}

export function StatisticCard({
  title,
  subtitle,
  scope,
  children,
  empty,
}: {
  title: string;
  subtitle: string;
  scope: string;
  children: ReactNode;
  empty?: string;
}) {
  const chart = useRef<HTMLDivElement>(null);
  const [copy, setCopy] = useState("");
  async function exportChart() {
    const svg = chart.current?.querySelector("svg");
    if (!svg) return;
    setCopy("Копируем…");
    try {
      setCopy(await copyStatistic(svg, title, subtitle, scope));
    } catch {
      setCopy("Не удалось скопировать");
    }
  }
  return (
    <Panel className="statistic-card">
      <div className="statistic-card-head">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <div className="statistic-copy">
          {copy && <span role="status">{copy}</span>}
          <IconButton
            label={`Копировать график «${title}»`}
            onClick={() => void exportChart()}
            disabled={!!empty || copy === "Копируем…"}
          >
            {copy === "Скопировано" ? <Check size={17} /> : <Copy size={17} />}
          </IconButton>
        </div>
      </div>
      <div ref={chart} className="statistic-plot">
        {empty ? <p>{empty}</p> : children}
      </div>
    </Panel>
  );
}
