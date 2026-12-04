import type { QueryRecord } from "../core/collector";
import { queryRecordModelKey } from "../core/queryRecordModelKey";

/** Per-model aggregate: model name -> { count, totalMs }. */
export type QueryStatsByModel = Record<
  string,
  { count: number; totalMs: number }
>;

/**
 * Per-model totals. The response payload splits raw SQL by its label
 * (`$raw (SELECT License, Employee)`); a log line keeps
 * the single `$raw` key (`splitRawByLabel: false`) so saved `@byModel.$raw.*`
 * queries keep working and labels do not mint new log attributes.
 */
export const buildQueryStatsByModel = (
  queries: QueryRecord[],
  { splitRawByLabel }: { splitRawByLabel: boolean }
): QueryStatsByModel => {
  const byModel: QueryStatsByModel = {};
  for (const query of queries) {
    const key = splitRawByLabel
      ? queryRecordModelKey(query)
      : (query.model ?? "$raw");
    const entry = byModel[key] ?? { count: 0, totalMs: 0 };
    entry.count += 1;
    entry.totalMs += query.durationMs;
    byModel[key] = entry;
  }
  return byModel;
};
