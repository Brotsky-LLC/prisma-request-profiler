/**
 * Per-request connection-checkout cost.
 *
 * Split out of `collector.ts` so that file stays within the repo's size limit
 * and keeps to one subject: this module owns everything about what a request
 * paid to *obtain* connections, while the collector owns what it paid to *run*
 * queries.
 *
 * These totals exist because `summarizePgPool`'s `poolWaitingCount` cannot
 * answer the question it appears to. That field is `pg-pool`'s
 * `_pendingQueue.length`, and a waiter leaves that queue before receiving its
 * client, so a request that queued for 400 ms reads `0` once it finishes. Only
 * timing the checkout attributes the wait to the request that paid it — see
 * `../instrumentPgPoolWait`.
 */

/** How a connection checkout was served, decided when `connect` was called. */
export type PoolCheckoutKind = "idle" | "created" | "queued";

/** One timed `pool.connect` checkout. */
export type PoolCheckoutRecord = {
  kind: PoolCheckoutKind;
  /** Wall-clock milliseconds from requesting a connection to receiving one. */
  waitMs: number;
};

/**
 * `queued` and `connect` costs are reported separately because they argue for
 * different knobs: queueing means the ceiling (`DATABASE_POOL_MAX`) is binding,
 * while connection setup means connections are not kept alive long enough
 * (`DATABASE_POOL_IDLE_TIMEOUT_MS`). A single summed "wait" would be
 * a large number with no way to tell which one it argues for.
 */
export type PoolWaitTotals = {
  /** Connection checkouts made during the request. */
  poolCheckoutCount: number;
  /** Checkouts that queued behind a full pool. */
  poolQueuedCount: number;
  /** Summed time spent queued behind a full pool. */
  poolQueueWaitMs: number;
  /** Longest single queue wait, so an average cannot hide one bad checkout. */
  poolQueueWaitMaxMs: number;
  /** Checkouts that opened a new connection. */
  poolCreatedCount: number;
  /** Summed time spent establishing new connections. */
  poolConnectMs: number;
};

export type PoolWaitAccumulator = {
  record: (checkout: PoolCheckoutRecord) => void;
  totals: () => PoolWaitTotals;
};

/** A fresh, zeroed accumulator. One per request; never shared. */
export const createPoolWaitAccumulator = (): PoolWaitAccumulator => {
  const totals: PoolWaitTotals = {
    poolCheckoutCount: 0,
    poolQueuedCount: 0,
    poolQueueWaitMs: 0,
    poolQueueWaitMaxMs: 0,
    poolCreatedCount: 0,
    poolConnectMs: 0,
  };

  return {
    record(checkout: PoolCheckoutRecord) {
      // A monotonic clock cannot produce these, but a fake pool in a test can;
      // clamp rather than let one bad sample poison a total that a capacity
      // decision will be read from.
      const waitMs = Number.isFinite(checkout.waitMs)
        ? Math.max(0, checkout.waitMs)
        : 0;

      totals.poolCheckoutCount += 1;

      if (checkout.kind === "queued") {
        totals.poolQueuedCount += 1;
        totals.poolQueueWaitMs += waitMs;
        totals.poolQueueWaitMaxMs = Math.max(totals.poolQueueWaitMaxMs, waitMs);
        return;
      }

      if (checkout.kind === "created") {
        totals.poolCreatedCount += 1;
        totals.poolConnectMs += waitMs;
      }

      // An "idle" checkout is counted but costs nothing worth attributing.
    },
    totals() {
      return {
        ...totals,
        poolQueueWaitMs: Math.round(totals.poolQueueWaitMs),
        poolQueueWaitMaxMs: Math.round(totals.poolQueueWaitMaxMs),
        poolConnectMs: Math.round(totals.poolConnectMs),
      };
    },
  };
};
