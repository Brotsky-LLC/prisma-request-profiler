/**
 * The `pg.Pool` fields this summary reads, as a structural type so tests and
 * callers can pass a plain object instead of standing up a real pool.
 */
export type PgPoolLike = {
  totalCount: number;
  idleCount: number;
  waitingCount: number;
  options?: { max?: number };
};

export type PgPoolSummary = {
  /** Connections currently open, idle or checked out. */
  poolTotalCount: number;
  /** Open connections nobody is using right now. */
  poolIdleCount: number;
  /**
   * Callers parked in the pool's pending queue *at this instant*, across the
   * whole process. Not this request's wait — see the note on
   * {@link summarizePgPool}.
   */
  poolWaitingCount: number;
  /** The ceiling those counts are measured against. */
  poolMax: number | null;
};

/**
 * Snapshots **instantaneous, process-wide** pool state.
 *
 * These are the pool's live counters at the moment they are read, describing
 * every request sharing this process. They are context, not per-request
 * attribution.
 *
 * In particular `poolWaitingCount` is `pg-pool`'s `_pendingQueue.length`, and a
 * waiter is removed from that queue *before* it is handed its client. A request
 * that queued for 400 ms therefore reads `0` here once it completes. **Never
 * read a zero as evidence that an operation did not wait for a connection** —
 * `poolQueueWaitMs`, measured per checkout by `instrumentPgPoolWait` and
 * aggregated on the request's query-stats collector, is the number that answers
 * that question.
 */
export const summarizePgPool = (pool: PgPoolLike): PgPoolSummary => {
  return {
    poolTotalCount: pool.totalCount,
    poolIdleCount: pool.idleCount,
    poolWaitingCount: pool.waitingCount,
    poolMax: pool.options?.max ?? null,
  };
};
