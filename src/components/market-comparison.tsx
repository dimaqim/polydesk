"use client";
import {
  ColorType,
  createChart,
  CrosshairMode,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
  type Time,
  TickMarkType,
} from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Maximize2 } from "lucide-react";
import type { Market } from "@/domain/types";
import { marketArtwork } from "@/domain/market-artwork";
import { dateTime, MarketMark, number, Tabs } from "./ui";
import { ru } from "@/lib/locale";

export default function MarketComparison({
  market,
  selected,
  onSelect,
}: {
  market: Market;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const { resolvedTheme } = useTheme();
  const [period, setPeriod] = useState("1D");
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const lines = useRef<ISeriesApi<"Line">[]>([]);
  const previous = useRef<{
    key: string;
    points: { time: number; value: number }[][];
  } | null>(null);
  const [hover, setHover] = useState<{
    time: number;
    values: (number | undefined)[];
  } | null>(null);
  const outcomes = market.outcomes.slice(0, 2);
  const points = useMemo(() => {
    const end = Math.max(
      ...market.outcomes.map((outcome) => outcome.history.at(-1)?.time ?? 0),
    );
    const window =
      period === "1H"
        ? 3600e3
        : period === "6H"
          ? 6 * 3600e3
          : period === "1D"
            ? 86400e3
            : Infinity;
    return market.outcomes
      .slice(0, 2)
      .map((outcome) =>
        [
          ...new Map(
            outcome.history
              .filter((point) => point.time >= end - window)
              .map((point) => [
                Math.floor(point.time / 1000),
                { time: Math.floor(point.time / 1000), value: point.value },
              ]),
          ).values(),
        ].sort((a, b) => a.time - b.time),
      );
  }, [market.outcomes, period]);
  useEffect(() => {
    if (!host.current) return;
    const style = getComputedStyle(host.current);
    const color = (token: string) => style.getPropertyValue(token).trim();
    const instance = createChart(host.current, {
      autoSize: true,
      height: 300,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: color("--muted"),
        fontFamily: getComputedStyle(document.body).fontFamily,
        fontSize: 12,
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: color("--chart-grid"), style: LineStyle.Dashed },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 3,
        tickMarkFormatter: (time: Time, type: TickMarkType) =>
          typeof time !== "number"
            ? null
            : new Intl.DateTimeFormat(
                "ru-RU",
                type <= TickMarkType.DayOfMonth
                  ? { day: "numeric", month: "short", timeZone: "Europe/Kyiv" }
                  : {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Europe/Kyiv",
                    },
              ).format(time * 1000),
      },
      localization: {
        locale: "ru-RU",
        timeFormatter: (time: Time) =>
          typeof time === "number" ? dateTime(time * 1000) : String(time),
      },
      handleScroll: {
        mouseWheel: false,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });
    lines.current = ["--outcome-a", "--outcome-b"].map((token) =>
      instance.addSeries(LineSeries, {
        color: color(token),
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        priceFormat: {
          type: "custom",
          minMove: 0.001,
          formatter: (value: number) => `${number(value * 100, 1)}%`,
        },
        autoscaleInfoProvider: () => ({
          priceRange: { minValue: 0, maxValue: 1 },
        }),
        crosshairMarkerRadius: 4,
      }),
    );
    chart.current = instance;
    previous.current = null;
    instance.subscribeCrosshairMove((event) => {
      if (
        !event.time ||
        !event.point ||
        event.point.x < 0 ||
        event.point.y < 0
      ) {
        setHover(null);
        return;
      }
      const values = lines.current.map((line) => {
        const point = event.seriesData.get(line);
        return point && "value" in point ? point.value : undefined;
      });
      if (typeof event.time === "number")
        setHover({ time: event.time * 1000, values });
    });
    return () => {
      instance.remove();
      chart.current = null;
      lines.current = [];
    };
  }, [resolvedTheme, market.id]);
  useEffect(() => {
    if (!chart.current || !lines.current.length) return;
    const key = `${market.id}:${period}`;
    const old = previous.current;
    points.forEach((data, index) => {
      const before = old?.points[index];
      if (
        old?.key === key &&
        before &&
        data.length === before.length &&
        data.every(
          (point, i) =>
            point.time === before[i].time && point.value === before[i].value,
        )
      )
        return;
      const append =
        old?.key === key &&
        before?.length &&
        data.length >= before.length &&
        data.length <= before.length + 1 &&
        data[0]?.time === before[0]?.time &&
        data.at(-1)!.time >= before.at(-1)!.time &&
        data
          .slice(0, -1)
          .every(
            (point, i) =>
              point.time === before[i]?.time &&
              point.value === before[i]?.value,
          );
      if (append && data.length)
        lines.current[index]?.update({
          time: data.at(-1)!.time as UTCTimestamp,
          value: data.at(-1)!.value,
        });
      else
        lines.current[index]?.setData(
          data.map((point) => ({
            time: point.time as UTCTimestamp,
            value: point.value,
          })),
        );
    });
    if (
      old?.key !== key ||
      (!old.points.some((data) => data.length) &&
        points.some((data) => data.length))
    )
      chart.current.timeScale().fitContent();
    previous.current = { key, points };
  }, [points, market.id, period, resolvedTheme]);
  const scores = market.score?.match(/^(\d+)\s*[-:]\s*(\d+)$/);
  return (
    <div className="market-comparison">
      {market.teams?.length === 2 && (
        <div className="matchup">
          {market.teams.map((team, index) => (
            <div key={`${team.name}:${index}`} className="matchup-team">
              <MarketMark
                symbol="G"
                color={index ? "#b98bdd" : "#78a7e8"}
                image={marketArtwork(team.logo)}
              />
              <strong>{team.name}</strong>
              {scores && (
                <span className="matchup-score">{scores[index + 1]}</span>
              )}
            </div>
          ))}
          <div className="matchup-middle">
            <span>{scores ? "Счёт" : "VS"}</span>
            {market.period && <small>{market.period}</small>}
          </div>
        </div>
      )}
      <div className="comparison-toolbar">
        <span>Вероятность исходов</span>
        <Tabs
          values={["1H", "6H", "1D", "All"]}
          value={period}
          onChange={setPeriod}
          label="Период графика"
          small
        />
      </div>
      <div
        className="comparison-legends"
        role="group"
        aria-label="Исход на графике"
      >
        {outcomes.map((outcome, index) => (
          <button
            type="button"
            key={outcome.id}
            aria-pressed={outcome.id === selected}
            onClick={() => onSelect(outcome.id)}
            style={
              {
                "--series-color": `var(--outcome-${index ? "b" : "a"})`,
              } as React.CSSProperties
            }
          >
            <span className="series-marker" />
            <span>{ru(outcome.name)}</span>
            <strong>
              {number((hover?.values[index] ?? outcome.price) * 100, 1)}%
            </strong>
          </button>
        ))}
      </div>
      <div
        className="comparison-canvas"
        role="group"
        aria-label={outcomes
          .map(
            (outcome) =>
              `${ru(outcome.name)}: ${number(outcome.price * 100, 1)}%`,
          )
          .join("; ")}
      >
        <div ref={host} />
        {!points.some((data) => data.length) && (
          <div className="comparison-empty">История ещё не получена</div>
        )}
        {hover && (
          <span className="comparison-date">{dateTime(hover.time)}</span>
        )}
        <button
          type="button"
          className="chart-reset"
          aria-label="Сбросить масштаб графика"
          onClick={() => chart.current?.timeScale().fitContent()}
        >
          <Maximize2 size={14} />
        </button>
      </div>
    </div>
  );
}
