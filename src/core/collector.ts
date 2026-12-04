import { AsyncLocalStorage } from "node:async_hooks";
import {
  createPoolWaitAccumulator,
  type PoolCheckoutRecord,
  type PoolWaitTotals,
} from "./poolWaitTotals";

export type {
  PoolCheckoutKind,
  PoolCheckoutRecord,
  PoolWaitTotals,
} from "./poolWaitTotals";

/**
 * Per-request database query observability.
 *
 * The Prisma client is a process-wide singleton shared across every concurrent
 * request, so we cannot hang per-operation counters off the client itself.
 * Instead we stash a {@link QueryStatsCollector} in an {@link AsyncLocalStorage}
 * store for the duration of each GraphQL request. The Prisma query-stats
 * extension (`../extensions/query-stats`) records into the active collector (if
 * any), and the GraphQL Yoga plugin reads it back once the operation finishes.
 *
 * Outside of a GraphQL request (background jobs, scripts, CLI tooling) there is no
 * active store, so recording is a cheap no-op.
 *
 * Soft-delete operation rewrites (`findUnique` -> `findFirst`) are paired with
 * the operation they rewrite inside the query-stats extension itself, via a
 * marker the patched `prisma-extension-soft-delete` stamps on re-issued args —
 * see `runRecordedOperation`. The collector only stores completed
 * records.
 *
 * This module lives under `src/lib/prisma/` because it is a cohesive
 * Prisma-query-observability helper module (store + accessors) rather than the
 * repo's one-function-per-file utility pattern.
 */

/** A single timed Prisma operation. */
export type QueryRecord = {
  /** Prisma model name, or `null` for raw / client-level operations. */
  model: string | null;
  /** Prisma operation name, e.g. `findMany`, `update`, `$queryRaw`. */
  action: string;
  /**
   * raw queries only: what the SQL does, e.g.
   * `SELECT License, Employee`, or the name a leading
   * `/* label: … *\/` comment gives it. See `describeRawSql`.
   */
  label?: string;
  /**
   * Offset, in milliseconds, from the request start ({@link
   * QueryStatsCollector.startedAt}) to when this query *began*. Together with
   * {@link durationMs} this lets the debug-bar waterfall place each bar on a
   * real timeline and reveal concurrency (queries issued under `Promise.all`
   * overlap) rather than a duration-only sequence.
   */
  startOffsetMs: number;
  /** Wall-clock duration of the Prisma operation in milliseconds. */
  durationMs: number;
};

/** Aggregated totals for a request's recorded queries. */
export type QueryStatsTotals = {
  queryCount: number;
  /** Sum of every query's duration (total DB work; overlaps count multiple times). */
  dbTotalMs: number;
  /**
   * Union of query intervals on the request timeline. Concurrent
   * queries only contribute once, so this tracks critical-path DB wait rather
   * than summed fan-out.
   */
  dbWallMs: number;
};

/**
 * Merge query intervals [start, end) into a wall-clock coverage length.
 * Overlapping concurrent queries count once.
 */
export const mergeQueryIntervalWallMs = (
  queries: readonly QueryRecord[]
): number => {
  if (queries.length === 0) return 0;

  const intervals = queries
    .map((query) => {
      const start = Math.max(0, query.startOffsetMs);
      const end = start + Math.max(0, query.durationMs);
      return { start, end };
    })
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start);

  if (intervals.length === 0) return 0;

  let wallMs = 0;
  let coveredStart = intervals[0].start;
  let coveredEnd = intervals[0].end;

  for (let i = 1; i < intervals.length; i++) {
    const next = intervals[i];
    if (next.start <= coveredEnd) {
      coveredEnd = Math.max(coveredEnd, next.end);
      continue;
    }
    wallMs += coveredEnd - coveredStart;
    coveredStart = next.start;
    coveredEnd = next.end;
  }
  wallMs += coveredEnd - coveredStart;

  return wallMs;
};

/**
 * Accumulates the queries executed during a single GraphQL request. One
 * collector is created per request in the GraphQL route handler.
 */
export type QueryStatsCollector = {
  /** `Date.now()` timestamp captured when the request handler started. */
  readonly startedAt: number;
  /** Every Prisma operation recorded so far, in completion order. */
  readonly queries: QueryRecord[];
  /** Append a completed query. Rounds duration to the nearest millisecond. */
  record: (record: QueryRecord) => void;
  /** Aggregate query count, summed DB work, and wall-clock DB coverage. */
  totals: () => QueryStatsTotals;
  /** Append a timed connection checkout. */
  recordPoolCheckout: (checkout: PoolCheckoutRecord) => void;
  /** Aggregate connection-checkout cost for the request. */
  poolTotals: () => PoolWaitTotals;
};

const queryStatsStore = new AsyncLocalStorage<QueryStatsCollector>();

/**
 * Create a fresh collector for a request.
 *
 * @param startedAt `Date.now()` captured at request start (used later to derive
 *   total request wall time).
 */
export const createQueryStatsCollector = (
  startedAt: number
): QueryStatsCollector => {
  const queries: QueryRecord[] = [];
  const poolWait = createPoolWaitAccumulator();

  return {
    startedAt,
    queries,
    record(record: QueryRecord) {
      queries.push({
        model: record.model,
        action: record.action,
        ...(record.label ? { label: record.label } : {}),
        startOffsetMs: Math.max(0, Math.round(record.startOffsetMs)),
        durationMs: Math.round(record.durationMs),
      });
    },
    totals() {
      let dbTotalMs = 0;
      for (const query of queries) {
        dbTotalMs += query.durationMs;
      }
      return {
        queryCount: queries.length,
        dbTotalMs,
        dbWallMs: mergeQueryIntervalWallMs(queries),
      };
    },
    recordPoolCheckout(checkout: PoolCheckoutRecord) {
      poolWait.record(checkout);
    },
    poolTotals() {
      return poolWait.totals();
    },
  };
};

/**
 * A collector for one GraphQL operation inside a (possibly batched) request.
 *
 * The client batches up to four operations into one `/api/graphql` POST, and
 * the request-wide collector is shared by all of them, so each operation's
 * "GraphQL operation DB metrics" line used to report every query the batch had
 * run so far: the operation that finished last was charged for its
 * siblings. A child keeps its own list for the operation's numbers and forwards
 * every record to `parent`, so the request-wide totals stay complete.
 *
 * Shares `parent.startedAt`, so offsets and `requestTotalMs` keep measuring
 * from the start of the HTTP request.
 */
export const createChildQueryStatsCollector = (
  parent: QueryStatsCollector
): QueryStatsCollector => {
  const own = createQueryStatsCollector(parent.startedAt);
  return {
    startedAt: own.startedAt,
    queries: own.queries,
    record(record: QueryRecord) {
      own.record(record);
      parent.record(record);
    },
    totals: own.totals,
    recordPoolCheckout(checkout: PoolCheckoutRecord) {
      own.recordPoolCheckout(checkout);
      parent.recordPoolCheckout(checkout);
    },
    poolTotals: own.poolTotals,
  };
};

/**
 * Run `fn` with `collector` bound as the active query-stats collector. Any
 * Prisma operation executed within (across awaits) is attributed to it.
 */
export const runWithQueryStats = <T>(
  collector: QueryStatsCollector,
  fn: () => T
): T => queryStatsStore.run(collector, fn);

/**
 * Run `fn` with **no** active collector, even inside a tracked request.
 *
 * Work that is deliberately detached from the request — `void`-ed background
 * writes that the response does not wait for — must not be attributed to the
 * operation. `runWithQueryStats` wraps the whole handler, and an
 * `AsyncLocalStorage` store propagates across awaits into any promise created
 * inside it, so a fire-and-forget chain inherits the collector and lands in the
 * request's counts. Whether it lands at all depends on whether it finishes
 * before the Yoga plugin snapshots `collector.totals()`, which makes
 * `prismaQueryCount` nondeterministic for one unchanged operation.
 *
 * `scripts/perf/gql-db-bench/loadBenchContext.ts` already documents the same
 * effect from the other direction, calling it "a racy, throttled, write-bearing
 * side effect worth 0-2 queries on a cold session" whose queries land in the
 * collector "only sometimes".
 *
 * This exits only the query-stats store. The audit-context store is a separate
 * `AsyncLocalStorage`, so a write run through here is still audit-scoped.
 */
export const runOutsideQueryStats = <T>(fn: () => T): T =>
  queryStatsStore.exit(fn);

/**
 * The collector bound to the current async context, or `undefined` when running
 * outside a tracked GraphQL request.
 */
export const getActiveQueryStatsCollector = ():
  | QueryStatsCollector
  | undefined => queryStatsStore.getStore();
