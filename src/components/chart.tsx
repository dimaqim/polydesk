"use client";
import { ru } from "@/lib/locale";
import {
  AreaSeries,
  ColorType,
  createChart,
  CrosshairMode,
  LineStyle,
  LineType,
  TickMarkType,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { Maximize2 } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";
import { cents, dateTime, money } from "./ui";
export default function Chart({
  data,
  price = false,
  pnl = false,
  height = 292,
  viewKey,
}: {
  data: { time: number; value: number }[];
  price?: boolean;
  pnl?: boolean;
  height?: number;
  viewKey?: string;
}) {
  const { resolvedTheme } = useTheme();
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Area"> | null>(null);
  const applied = useRef<{
    series: ISeriesApi<"Area">;
    data: { time: number; value: number }[];
    viewKey?: string;
  } | null>(null);
  const [point, setPoint] = useState<{
    time: number;
    value: number;
    x: number;
    y: number;
    width: number;
  } | null>(null);
  const format = (v: number) => (price ? cents(v) : money(v, 2));
  useEffect(() => {
    if (!host.current) return;
    const styles = getComputedStyle(host.current);
    const color = (name: string) => styles.getPropertyValue(name).trim();
    const instance = createChart(host.current, {
      autoSize: true,
      height,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: color("--muted"),
        fontSize: 12,
        fontFamily: getComputedStyle(document.body).fontFamily,
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: color("--chart-grid"), style: LineStyle.Dashed },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: color("--chart-crosshair"),
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: color("--elevated"),
        },
        horzLine: {
          color: color("--chart-crosshair"),
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: color("--elevated"),
        },
      },
      rightPriceScale: {
        borderVisible: false,
        scaleMargins: { top: 0.16, bottom: 0.14 },
      },
      localization: {
        timeFormatter: (time: Time) =>
          typeof time === "number" ? dateTime(time * 1000) : String(time),
      },
      timeScale: {
        tickMarkFormatter: (time: Time, type: TickMarkType) => {
          if (typeof time !== "number") return null;
          const date = new Date(time * 1000);
          return new Intl.DateTimeFormat(
            "ru-RU",
            type === TickMarkType.Year
              ? { year: "numeric", timeZone: "Europe/Kyiv" }
              : type === TickMarkType.Month
                ? { month: "short", timeZone: "Europe/Kyiv" }
                : type === TickMarkType.DayOfMonth
                  ? { day: "numeric", month: "short", timeZone: "Europe/Kyiv" }
                  : {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "Europe/Kyiv",
                    },
          ).format(date);
        },
        borderVisible: false,
        timeVisible: price,
        secondsVisible: false,
        rightOffset: 1,
        barSpacing: 14,
        fixLeftEdge: true,
        fixRightEdge: true,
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
    const line = instance.addSeries(AreaSeries, {
      lineColor: color("--chart"),
      lineWidth: 2,
      lineType: LineType.Simple,
      topColor: color("--chart-top"),
      bottomColor: color("--chart-bottom"),
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: true,
      crosshairMarkerRadius: 4,
      crosshairMarkerBorderWidth: 2,
      crosshairMarkerBorderColor: color("--panel"),
      crosshairMarkerBackgroundColor: color("--chart"),
      priceFormat: {
        type: "custom",
        minMove: price ? 0.001 : 0.01,
        formatter: (n: number) => (price ? cents(n) : money(n, 0)),
      },
    });
    chart.current = instance;
    series.current = line;
    instance.subscribeCrosshairMove((param) => {
      if (
        !param.time ||
        !param.point ||
        param.point.x < 0 ||
        param.point.y < 0
      ) {
        setPoint(null);
        return;
      }
      const value = param.seriesData.get(line);
      if (value && "value" in value && typeof param.time === "number")
        setPoint({
          time: param.time * 1000,
          value: value.value,
          x: param.point.x,
          y: param.point.y,
          width: host.current?.clientWidth ?? 300,
        });
    });
    return () => {
      instance.remove();
      chart.current = null;
      series.current = null;
    };
  }, [resolvedTheme, price, height]);
  useEffect(() => {
    if (!series.current || !chart.current) return;
    const previous = applied.current;
    if (
      previous?.series === series.current &&
      previous.viewKey === viewKey &&
      previous.data.length === data.length &&
      data.every(
        (p, i) =>
          p.time === previous.data[i].time &&
          p.value === previous.data[i].value,
      )
    )
      return;
    const resetView =
      previous?.series !== series.current || previous?.viewKey !== viewKey;
    applied.current = { series: series.current, data, viewKey };
    const unique = new Map<number, number>();
    for (const p of data) unique.set(Math.floor(p.time / 1000), p.value);
    series.current.setData(
      [...unique]
        .sort((a, b) => a[0] - b[0])
        .map(([time, value]) => ({ time: time as UTCTimestamp, value })),
    );
    if (resetView) chart.current.timeScale().fitContent();
  }, [data, resolvedTheme, price, height, viewKey]);
  return (
    <div
      className="financial-chart"
      role="group"
      aria-label={ru(
        `${price ? "Outcome price" : pnl ? "Profit and loss" : "Portfolio equity"} history. Latest ${format(data.at(-1)?.value ?? 0)}. Drag or pinch to zoom; move to inspect exact values.`,
      )}
      style={{ height }}
    >
      <div className="chart-canvas" ref={host} style={{ height }} />
      {point && (
        <div
          className="financial-tooltip"
          style={{
            left: Math.min(Math.max(12, point.x + 16), point.width - 170),
            top: Math.min(Math.max(12, point.y - 65), height - 80),
          }}
        >
          <span>{ru(dateTime(point.time))}</span>
          <strong>{ru(format(point.value))}</strong>
        </div>
      )}
      <button
        className="chart-reset"
        aria-label={ru("Reset chart zoom")}
        onClick={() => chart.current?.timeScale().fitContent()}
        title={ru("Reset chart zoom")}
      >
        <Maximize2 size={13} />
      </button>
    </div>
  );
}
