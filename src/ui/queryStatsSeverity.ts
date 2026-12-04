/**
 * Severity classification for the debug-bar DB query stats: flags GraphQL
 * operations (and individual Prisma queries) that are heavy on query count or
 * DB time so offenders stand out in the feed. Thresholds are tunable starting
 * points, not SLOs.
 */

import type { MetricPillTone } from "../util/format";

export type Severity = "ok" | "warn" | "high";

type SeverityThresholds = {
  warn: number;
  high: number;
};

/** Prisma queries per GraphQL operation (N+1 territory once elevated). */
export const QUERY_COUNT_THRESHOLDS: SeverityThresholds = {
  warn: 15,
  high: 40,
};

/** DB wall-clock coverage per GraphQL operation, in ms. */
export const DB_MS_THRESHOLDS: SeverityThresholds = { warn: 250, high: 1000 };

/** A single Prisma query's duration, in ms. */
export const SINGLE_QUERY_MS_THRESHOLDS: SeverityThresholds = {
  warn: 50,
  high: 200,
};

const bucket = (value: number, thresholds: SeverityThresholds): Severity => {
  if (value >= thresholds.high) return "high";
  if (value >= thresholds.warn) return "warn";
  return "ok";
};

export const queryCountSeverity = (count: number): Severity =>
  bucket(count, QUERY_COUNT_THRESHOLDS);

export const dbMsSeverity = (ms: number): Severity =>
  bucket(ms, DB_MS_THRESHOLDS);

export const queryMsSeverity = (ms: number): Severity =>
  bucket(ms, SINGLE_QUERY_MS_THRESHOLDS);

const SEVERITY_RANK: Record<Severity, number> = { ok: 0, warn: 1, high: 2 };

/** Worst of the query-count and DB-time severities, for the summary row. */
export const operationSeverity = (
  queryCount: number,
  dbWallMs: number
): Severity => {
  const count = queryCountSeverity(queryCount);
  const db = dbMsSeverity(dbWallMs);
  return SEVERITY_RANK[count] >= SEVERITY_RANK[db] ? count : db;
};

/**
 * Metric-pill tone per severity: severity is a tone, not raw
 * Tailwind hues, so the pill uses the app's theme-aware severity tokens.
 */
export const severityTone: Record<Severity, MetricPillTone> = {
  ok: "positive",
  warn: "warning",
  high: "critical",
};

/** Solid fill per severity for timeline/waterfall bars. */
export const severityBarClass: Record<Severity, string> = {
  ok: "bg-green-500",
  warn: "bg-amber-500",
  high: "bg-red-500",
};

/**
 * Concrete hex fills per severity (Tailwind green/amber/red-500) for contexts
 * that can't use utility classes, e.g. Recharts `fill` props in the timeseries.
 */
export const severityHexColor: Record<Severity, string> = {
  ok: "#22c55e",
  warn: "#f59e0b",
  high: "#ef4444",
};
