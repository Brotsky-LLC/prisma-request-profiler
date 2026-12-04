import type { QueryStatsEntry } from "../apollo/queryStatsStore";
import { operationSeverity } from "./queryStatsSeverity";

/**
 * Buckets captured GraphQL operations into a uniform time grid so the debug bar
 * can render a DataDog-style stacked timeseries (DB wall time over time, split
 * by severity) instead of a single tick per operation. Pure/testable — the
 * React chart consumes {@link buildQueryStatsTimeseries}'s output directly.
 */

/** One uniform time slot with per-severity aggregates. */
export interface TimeseriesBucket {
  /** Bucket start timestamp (ms since epoch). */
  startMs: number;
  /** Bucket end timestamp (ms since epoch, exclusive). */
  endMs: number;
  /** Summed DB wall time (ms) for operations in this bucket, by severity. */
  dbMsOk: number;
  dbMsWarn: number;
  dbMsHigh: number;
  /** Operation counts in this bucket, by severity. */
  countOk: number;
  countWarn: number;
  countHigh: number;
  /** Bucket totals. */
  totalDbMs: number;
  totalCount: number;
}

export interface Timeseries {
  buckets: TimeseriesBucket[];
  /** Uniform bucket width in ms. */
  bucketMs: number;
  minMs: number;
  maxMs: number;
}

/** Default number of buckets across the captured window. */
export const DEFAULT_BUCKET_COUNT = 40;

const emptyBucket = (startMs: number, endMs: number): TimeseriesBucket => ({
  startMs,
  endMs,
  dbMsOk: 0,
  dbMsWarn: 0,
  dbMsHigh: 0,
  countOk: 0,
  countWarn: 0,
  countHigh: 0,
  totalDbMs: 0,
  totalCount: 0,
});

/**
 * Aggregate entries into `bucketCount` equal-width time buckets spanning the
 * first to the last capture. Each operation contributes its DB wall time and a
 * count to the bucket matching its capture time, keyed by severity.
 */
export const buildQueryStatsTimeseries = (
  entries: QueryStatsEntry[],
  bucketCount: number = DEFAULT_BUCKET_COUNT
): Timeseries => {
  const count = Math.max(1, Math.floor(bucketCount));

  if (entries.length === 0) {
    return { buckets: [], bucketMs: 0, minMs: 0, maxMs: 0 };
  }

  const timestamps = entries.map((entry) => entry.at);
  const minMs = Math.min(...timestamps);
  const maxMs = Math.max(...timestamps);
  const span = Math.max(1, maxMs - minMs);
  const bucketMs = span / count;

  const buckets: TimeseriesBucket[] = Array.from({ length: count }, (_, i) =>
    emptyBucket(minMs + i * bucketMs, minMs + (i + 1) * bucketMs)
  );

  for (const entry of entries) {
    const index = Math.min(
      count - 1,
      Math.max(0, Math.floor((entry.at - minMs) / bucketMs))
    );
    const bucket = buckets[index];
    const severity = operationSeverity(entry.prismaQueryCount, entry.dbWallMs);
    bucket.totalDbMs += entry.dbWallMs;
    bucket.totalCount += 1;
    if (severity === "high") {
      bucket.dbMsHigh += entry.dbWallMs;
      bucket.countHigh += 1;
    } else if (severity === "warn") {
      bucket.dbMsWarn += entry.dbWallMs;
      bucket.countWarn += 1;
    } else {
      bucket.dbMsOk += entry.dbWallMs;
      bucket.countOk += 1;
    }
  }

  return { buckets, bucketMs, minMs, maxMs };
};
