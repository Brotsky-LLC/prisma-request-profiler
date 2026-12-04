import { getActiveQueryStatsCollector } from "../core/collector";
import type { PoolCheckoutKind } from "../core/poolWaitTotals";

/**
 * The `pg.Pool` surface this instrumentation needs, as a structural type so
 * tests can drive it with a fake pool instead of a real database.
 */
export type InstrumentablePgPool = {
  connect: {
    (): Promise<unknown>;
    (
      callback: (
        err: Error | undefined,
        client?: unknown,
        done?: unknown
      ) => void
    ): void;
  };
  totalCount: number;
  idleCount: number;
  options?: { max?: number };
};

/**
 * Why this exists, and why the pool-count snapshot alone was not enough
 *.
 *
 * `summarizePgPool` reads `pool.waitingCount` once, when the GraphQL operation
 * finishes. In `pg-pool` that field is `_pendingQueue.length`, and a waiter is
 * `shift()`ed off that queue *before* its client is handed over
 * (`pg-pool/index.js`). So by the time an operation completes, its own wait has
 * already been erased from the number: a request that queued for 400 ms logs
 * `poolWaitingCount: 0` and is indistinguishable from one that never waited.
 * Drawing "the pool was never the bottleneck" from a run of zeroes would be
 * exactly the false negative the telemetry was added to prevent.
 *
 * Measuring the checkout itself is the only honest way to attribute the wait to
 * the request that paid it, so this wraps `pool.connect` and times it.
 *
 * **Two costs hide inside one checkout, and they have opposite remedies**, so
 * they are recorded separately rather than summed:
 *
 * - `queued` — every connection was checked out and this caller sat in the
 *   pending queue. This is the *ceiling* binding, and the only thing that
 *   raising `DATABASE_POOL_MAX` can fix.
 * - `created` — the pool was under its ceiling with nothing idle, so a new
 *   connection was opened and the caller paid TCP + TLS + auth (~450 ms against
 *   the production database). Raising the ceiling cannot help this; a longer
 *   `DATABASE_POOL_IDLE_TIMEOUT_MS` can.
 *
 * Collapsing the two into one "wait" number would reproduce the original
 * defect in a subtler form — a large value with no way to tell which knob it
 * argues for.
 *
 * The classification is made from public counters *at call time*, because that
 * is the only moment the pool still describes the decision it is about to make.
 */
const classifyCheckout = (pool: InstrumentablePgPool): PoolCheckoutKind => {
  // An idle client is handed over without opening a socket or queueing.
  if (pool.idleCount > 0) return "idle";

  const max = pool.options?.max;
  // No idle client and room under the ceiling: pg opens a new connection.
  if (typeof max === "number" && pool.totalCount < max) return "created";

  // No idle client and no room: this caller joins `_pendingQueue`. When the
  // pool does not expose a ceiling we cannot tell these apart, so we report the
  // conservative answer rather than inventing contention that may not exist.
  return typeof max === "number" ? "queued" : "created";
};

/**
 * Times every connection checkout and attributes it to the request that made
 * it.
 *
 * The active collector is captured **synchronously, when `connect` is called**,
 * rather than read again on completion. `pool.query` uses the callback form of
 * `connect`, and a queued callback is invoked from whichever async context
 * released the connection — usually a *different* request. Reading
 * `AsyncLocalStorage` at completion time would therefore bill the wait to
 * whoever happened to free the client, which is precisely backwards.
 *
 * Outside a tracked GraphQL request (background jobs, scripts, CLI) there is no
 * collector, and this adds one `getStore()` call and nothing else.
 *
 * Idempotent: calling it twice on the same pool would double-count, so the
 * wrapper marks the pool and later calls are ignored.
 */
const INSTRUMENTED = Symbol.for("prisma-request-profiler.pgPoolWaitInstrumented");

export const instrumentPgPoolWait = <TPool extends InstrumentablePgPool>(
  pool: TPool
): TPool => {
  const marked = pool as TPool & { [INSTRUMENTED]?: boolean };
  if (marked[INSTRUMENTED]) return pool;
  marked[INSTRUMENTED] = true;

  const originalConnect = pool.connect.bind(pool) as (
    callback?: unknown
  ) => unknown;

  const instrumentedConnect = (callback?: unknown): unknown => {
    const collector = getActiveQueryStatsCollector();
    if (!collector) return originalConnect(callback);

    const kind = classifyCheckout(pool);
    const startedAt = performance.now();
    const finish = () => {
      collector.recordPoolCheckout({
        kind,
        waitMs: performance.now() - startedAt,
      });
    };

    if (typeof callback === "function") {
      const wrapped = (...args: unknown[]) => {
        finish();
        (callback as (...a: unknown[]) => void)(...args);
      };
      return originalConnect(wrapped);
    }

    // A rejected checkout (connection timeout, pool ended) still consumed real
    // wall time the request waited through, so it is recorded before rethrowing.
    return (originalConnect() as Promise<unknown>).then(
      (client) => {
        finish();
        return client;
      },
      (error: unknown) => {
        finish();
        throw error;
      }
    );
  };

  pool.connect = instrumentedConnect as TPool["connect"];
  return pool;
};
