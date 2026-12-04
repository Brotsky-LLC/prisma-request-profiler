import { describe, expect, test } from "bun:test";

import {
  buildQueryStatsTimeseries,
  DEFAULT_BUCKET_COUNT,
} from "../src/ui/queryStatsTimeseries";
import type { QueryStatsEntry } from "../src/apollo/queryStatsStore";

let nextId = 1;
const entry = (
  at: number,
  dbWallMs: number,
  prismaQueryCount = 3
): QueryStatsEntry => ({
  id: nextId++,
  operationName: "Op",
  operationType: "QUERY",
  status: "success",
  requestTotalMs: dbWallMs + 10,
  prismaQueryCount,
  dbTotalMs: dbWallMs * 5,
  dbWallMs,
  queries: [],
  variables: {},
  at,
});

describe("buildQueryStatsTimeseries", () => {
  test("returns an empty series for no entries", () => {
    const series = buildQueryStatsTimeseries([]);
    expect(series.buckets).toEqual([]);
    expect(series.bucketMs).toBe(0);
  });

  test("produces the default number of buckets", () => {
    const series = buildQueryStatsTimeseries([entry(1000, 100)]);
    expect(series.buckets).toHaveLength(DEFAULT_BUCKET_COUNT);
    expect(series.minMs).toBe(1000);
    expect(series.maxMs).toBe(1000);
  });

  test("assigns entries and aggregates DB wall time by severity", () => {
    // db<250 => ok, 250<=db<1000 => warn, db>=1000 => high
    const ok = entry(1000, 100); // bucket 0
    const warn = entry(1150, 300); // bucket 1
    const high = entry(1300, 1500); // bucket 2
    const series = buildQueryStatsTimeseries([ok, warn, high], 3);

    expect(series.buckets).toHaveLength(3);
    expect(series.bucketMs).toBe(100);

    expect(series.buckets[0].countOk).toBe(1);
    expect(series.buckets[0].dbMsOk).toBe(100);
    expect(series.buckets[0].totalDbMs).toBe(100);

    expect(series.buckets[1].countWarn).toBe(1);
    expect(series.buckets[1].dbMsWarn).toBe(300);

    expect(series.buckets[2].countHigh).toBe(1);
    expect(series.buckets[2].dbMsHigh).toBe(1500);
    expect(series.buckets[2].totalCount).toBe(1);
  });

  test("stacks multiple operations landing in the same bucket", () => {
    const series = buildQueryStatsTimeseries(
      [entry(1000, 100), entry(1010, 50)],
      1
    );
    expect(series.buckets).toHaveLength(1);
    expect(series.buckets[0].totalCount).toBe(2);
    expect(series.buckets[0].totalDbMs).toBe(150);
  });
});
