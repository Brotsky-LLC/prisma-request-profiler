"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { QueryStatsEntry } from "../apollo/queryStatsStore";
import { formatCount } from "../util/format";
import { formatMillis } from "../util/format";
import { severityHexColor } from "./queryStatsSeverity";
import {
  buildQueryStatsTimeseries,
  type TimeseriesBucket,
} from "./queryStatsTimeseries";

interface QueryStatsTimelineProps {
  /** Captured operations, newest first (as stored). */
  entries: QueryStatsEntry[];
}

const timeLabel = (ms: number): string =>
  new Date(ms).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });

const yTickLabel = (ms: number): string => (ms > 0 ? formatMillis(ms) : "0");

const LEGEND: { key: "ok" | "warn" | "high"; label: string }[] = [
  { key: "ok", label: "Healthy" },
  { key: "warn", label: "Warning" },
  { key: "high", label: "High" },
];

/** Recharts tooltip payload item narrowed to what we read. */
interface TooltipPayloadItem {
  payload: TimeseriesBucket;
}

const ChartTooltip = ({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const bucket = payload[0].payload;
  if (bucket.totalCount === 0) return null;

  return (
    <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md">
      <p className="font-medium tabular-nums">
        {timeLabel(bucket.startMs)} – {timeLabel(bucket.endMs)}
      </p>
      <p className="text-muted-foreground">
        {formatCount(bucket.totalCount)} ops · {formatMillis(bucket.totalDbMs)}{" "}
        DB wall
      </p>
      <div className="mt-1 space-y-0.5">
        {bucket.countHigh > 0 && (
          <p style={{ color: severityHexColor.high }}>
            High: {formatCount(bucket.countHigh)} ·{" "}
            {formatMillis(bucket.dbMsHigh)}
          </p>
        )}
        {bucket.countWarn > 0 && (
          <p style={{ color: severityHexColor.warn }}>
            Warning: {formatCount(bucket.countWarn)} ·{" "}
            {formatMillis(bucket.dbMsWarn)}
          </p>
        )}
        {bucket.countOk > 0 && (
          <p style={{ color: severityHexColor.ok }}>
            Healthy: {formatCount(bucket.countOk)} ·{" "}
            {formatMillis(bucket.dbMsOk)}
          </p>
        )}
      </div>
    </div>
  );
};

/**
 * DataDog-style timeseries of database load: operations are bucketed into a
 * uniform time grid and drawn as stacked bars whose height is DB wall time,
 * split by severity. Gridlines, a value y-axis, time x-axis ticks, and a hover
 * tooltip make heavy periods easy to spot at a glance.
 */
export const QueryStatsTimeline = ({ entries }: QueryStatsTimelineProps) => {
  if (entries.length === 0) return null;

  const { buckets } = buildQueryStatsTimeseries(entries);
  const tickInterval = Math.max(1, Math.floor(buckets.length / 6));

  return (
    <div className="rounded-md border p-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-medium text-muted-foreground">
          DB wall time over time
        </p>
        <div className="flex items-center gap-3 text-[10px] text-muted-foreground">
          {LEGEND.map(({ key, label }) => (
            <span key={key} className="flex items-center gap-1">
              <span
                className="inline-block size-2 rounded-[2px]"
                style={{ backgroundColor: severityHexColor[key] }}
              />
              {label}
            </span>
          ))}
        </div>
      </div>

      <ResponsiveContainer width="100%" height={160}>
        <BarChart
          data={buckets}
          margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
          barCategoryGap={1}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            className="stroke-border"
          />
          <XAxis
            dataKey="startMs"
            tickFormatter={timeLabel}
            interval={tickInterval}
            tick={{ fontSize: 10 }}
            className="fill-muted-foreground"
            stroke="currentColor"
            tickLine={false}
          />
          <YAxis
            width={52}
            tickFormatter={yTickLabel}
            tick={{ fontSize: 10 }}
            className="fill-muted-foreground"
            stroke="currentColor"
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            content={<ChartTooltip />}
            cursor={{ fill: "currentColor", opacity: 0.06 }}
          />
          <Bar
            dataKey="dbMsOk"
            stackId="db"
            fill={severityHexColor.ok}
            isAnimationActive={false}
          />
          <Bar
            dataKey="dbMsWarn"
            stackId="db"
            fill={severityHexColor.warn}
            isAnimationActive={false}
          />
          <Bar
            dataKey="dbMsHigh"
            stackId="db"
            fill={severityHexColor.high}
            radius={[2, 2, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
