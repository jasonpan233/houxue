"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";
import type {
  FinancialMetricKey,
  FinancialMetricsData,
  FinancialMetricSeries,
} from "@/lib/types";
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@/components/ui/chart";

interface FinancialMetricsProps {
  data: FinancialMetricsData;
}

interface FinancialMetricChartDatum {
  label: string;
  value: number | null;
  missingReasons: string[];
}

const METRIC_COLORS: Record<FinancialMetricKey, string> = {
  currentRatio: "oklch(0.58 0.14 196)",
  debtAssetRatio: "oklch(0.56 0.16 242)",
  returnOnEquity: "oklch(0.62 0.17 145)",
  returnOnAssets: "oklch(0.64 0.16 74)",
  grossMargin: "oklch(0.58 0.18 28)",
  netMargin: "oklch(0.52 0.16 328)",
  operatingCashFlowNet: "oklch(0.62 0.16 177)",
  investingCashFlowNet: "oklch(0.60 0.17 302)",
  financingCashFlowNet: "oklch(0.65 0.16 42)",
};

function formatMetricValue(
  value: number,
  unit: string,
  fractionDigits: number,
) {
  return `${value.toFixed(fractionDigits)}${unit}`;
}

function formatFiscalYearTick(label: string) {
  const matchedYear = label.match(/\d{4}/)?.[0];
  return matchedYear ?? label;
}

function FinancialMetricTooltip({
  active,
  payload,
  label,
  unit,
  fractionDigits,
}: {
  active?: boolean;
  payload?: Array<{
    payload?: FinancialMetricChartDatum;
    value?: number | null;
  }>;
  label?: string | number;
  unit: string;
  fractionDigits: number;
}) {
  if (!active) {
    return null;
  }

  const datum = payload?.[0]?.payload;
  const value = payload?.[0]?.value;

  return (
    <div className="grid min-w-32 gap-1.5 rounded-md border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <div className="font-medium">{datum?.label ?? label}</div>
      {typeof value === "number" ? (
        <div className="font-mono font-medium tabular-nums">
          {formatMetricValue(value, unit, fractionDigits)}
        </div>
      ) : (
        <div className="text-muted-foreground">
          {datum?.missingReasons.join("，") || "缺少可计算数据"}
        </div>
      )}
    </div>
  );
}

function FinancialMetricPanel({ metric }: { metric: FinancialMetricSeries }) {
  const chartData: FinancialMetricChartDatum[] = metric.points.map((point) => ({
    label: point.label,
    value: point.value,
    missingReasons: point.missingReasons,
  }));
  const chartConfig = {
    value: {
      label: metric.label,
      color: METRIC_COLORS[metric.key],
    },
  } satisfies ChartConfig;
  const availablePoints = metric.points.filter(
    (point) => typeof point.value === "number",
  );
  const missingPoints = metric.points.filter(
    (point) => point.missingReasons.length > 0,
  );
  const latestValue = [...availablePoints].at(-1)?.value ?? null;

  return (
    <section className="min-w-0 rounded-md border bg-background p-4">
      <div className="flex min-h-11 items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{metric.label}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {availablePoints.length}/{metric.points.length} 年可计算
          </p>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-mono text-lg font-semibold tabular-nums">
            {latestValue === null
              ? "--"
              : formatMetricValue(
                  latestValue,
                  metric.unit,
                  metric.fractionDigits,
                )}
          </div>
          <div className="text-xs text-muted-foreground">最近值</div>
        </div>
      </div>

      {availablePoints.length ? (
        <ChartContainer
          config={chartConfig}
          className="mt-3 h-44 w-full [aspect-ratio:auto]"
          initialDimension={{ width: 360, height: 176 }}
        >
          <BarChart
            accessibilityLayer
            data={chartData}
            margin={{ left: 0, right: 4, top: 8, bottom: 0 }}
          >
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              interval={0}
              tickMargin={8}
              tick={{ fontSize: 11 }}
              tickFormatter={(value) => formatFiscalYearTick(String(value))}
            />
            <YAxis
              width={34}
              tickLine={false}
              axisLine={false}
              tickMargin={6}
              tick={{ fontSize: 11 }}
              tickFormatter={(value) =>
                typeof value === "number"
                  ? value.toFixed(metric.unit === "%" ? 0 : 1)
                  : String(value)
              }
            />
            <ChartTooltip
              cursor={false}
              content={
                <FinancialMetricTooltip
                  unit={metric.unit}
                  fractionDigits={metric.fractionDigits}
                />
              }
            />
            <Bar
              dataKey="value"
              fill="var(--color-value)"
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      ) : (
        <div className="mt-3 flex h-44 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
          暂无可计算数据
        </div>
      )}

      {missingPoints.length ? (
        <div className="mt-3 max-h-28 overflow-auto rounded-md bg-muted/40 px-3 py-2 text-xs leading-5 text-muted-foreground">
          {missingPoints.map((point) => (
            <p key={point.reportDate}>
              {point.label}：{point.missingReasons.join("，")}，无法计算
              {metric.label}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function FinancialMetrics({ data }: FinancialMetricsProps) {
  const visiblePeriodCount = data.columns.length;

  if (!visiblePeriodCount) {
    return (
      <div className="flex min-h-64 items-center justify-center text-sm text-muted-foreground">
        当前没有可计算财务指标的年报期。
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {visiblePeriodCount < data.requestedPeriodCount ? (
        <div className="rounded-md border border-dashed px-4 py-3 text-sm text-muted-foreground">
          当前仅有 {visiblePeriodCount} 个共同年报期，少于{" "}
          {data.requestedPeriodCount} 年。
        </div>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        {data.metrics.map((metric) => (
          <FinancialMetricPanel key={metric.key} metric={metric} />
        ))}
      </div>
    </div>
  );
}
