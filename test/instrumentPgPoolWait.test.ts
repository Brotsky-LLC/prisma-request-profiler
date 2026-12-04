import { describe, expect, test } from "bun:test";
import { instrumentPgPoolWait } from "../src/pg/instrumentPgPoolWait";
import {
  createQueryStatsCollector,
  runWithQueryStats,
} from "../src/core/collector";

/**
 * A pool that reproduces the part of `pg-pool` this instrumentation exists to
 * work around: a waiter is `shift()`ed off `_pendingQueue` *before* it is handed
 * its client, so `waitingCount` has already forgotten the wait by the time the
 * caller resumes.
 */
const createFakePool = (max: number) => {
  const pending: ((client: unknown) => void)[] = [];
  let checkedOut = 0;
  let opened = 0;
  const idle: unknown[] = [];

  const pool = {
    get totalCount() {
      return opened;
    },
    get idleCount() {
      return idle.length;
    },
    get waitingCount() {
      return pending.length;
    },
    options: { max },
    connect(callback?: (err: undefined, client: unknown) => void) {
      const hand = (client: unknown) => {
        checkedOut += 1;
        if (callback) {
          callback(undefined, client);
          return;
        }
      };

      if (idle.length > 0) {
        const client = idle.pop();
        if (callback) {
          hand(client);
          return undefined;
        }
        checkedOut += 1;
        return Promise.resolve(client);
      }

      if (opened < max) {
        opened += 1;
        const client = { id: opened };
        if (callback) {
          hand(client);
          return undefined;
        }
        checkedOut += 1;
        return Promise.resolve(client);
      }

      // Full: queue. Matches pg-pool — the resolver removes the waiter from the
      // queue first, then delivers the client.
      if (callback) {
        pending.push((client) => callback(undefined, client));
        return undefined;
      }
      return new Promise((resolve) => {
        pending.push((client) => resolve(client));
      });
    },
    /** Return a client, waking one queued waiter exactly as pg-pool does. */
    release(client: unknown) {
      checkedOut -= 1;
      const next = pending.shift();
      if (next) {
        next(client);
        return;
      }
      idle.push(client);
    },
    get checkedOutCount() {
      return checkedOut;
    },
  };

  return pool;
};

describe("instrumentPgPoolWait", () => {
  test("attributes a real queue wait to the request, while the pool's own waitingCount has already forgotten it", async () => {
    const pool = createFakePool(1);
    instrumentPgPoolWait(pool as never);

    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, async () => {
      // First checkout takes the only connection.
      const first = await (pool.connect() as Promise<unknown>);

      // Second checkout has nowhere to go and queues.
      const secondPromise = pool.connect() as Promise<unknown>;
      expect(pool.waitingCount).toBe(1);

      // Let real time pass so the wait is measurable, then release.
      await new Promise((resolve) => setTimeout(resolve, 25));
      pool.release(first);
      await secondPromise;

      // The regression this guards: once the waiter is served, the pool counter
      // reads zero even though the request really did wait.
      expect(pool.waitingCount).toBe(0);
    });

    const totals = collector.poolTotals();
    expect(totals.poolQueuedCount).toBe(1);
    expect(totals.poolQueueWaitMs).toBeGreaterThan(0);
    expect(totals.poolQueueWaitMaxMs).toBeGreaterThan(0);
    expect(totals.poolCheckoutCount).toBe(2);
  });

  test("records connection setup separately from queue contention, because they argue for different knobs", async () => {
    const pool = createFakePool(4);
    instrumentPgPoolWait(pool as never);
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, async () => {
      await (pool.connect() as Promise<unknown>);
      await (pool.connect() as Promise<unknown>);
    });

    const totals = collector.poolTotals();
    expect(totals.poolCreatedCount).toBe(2);
    expect(totals.poolQueuedCount).toBe(0);
    expect(totals.poolQueueWaitMs).toBe(0);
  });

  test("does not bill a queued wait to whichever request happened to release the connection", async () => {
    const pool = createFakePool(1);
    instrumentPgPoolWait(pool as never);

    const waiter = createQueryStatsCollector(Date.now());
    const releaser = createQueryStatsCollector(Date.now());

    let held: unknown;
    await runWithQueryStats(waiter, async () => {
      held = await (pool.connect() as Promise<unknown>);
    });

    // The waiting request queues...
    let queued!: Promise<unknown>;
    runWithQueryStats(waiter, () => {
      queued = pool.connect() as Promise<unknown>;
    });

    // ...and an unrelated request is what frees the connection.
    await runWithQueryStats(releaser, async () => {
      pool.release(held);
      await queued;
    });

    expect(waiter.poolTotals().poolQueuedCount).toBe(1);
    expect(releaser.poolTotals().poolQueuedCount).toBe(0);
    expect(releaser.poolTotals().poolCheckoutCount).toBe(0);
  });

  test("times the callback form too, since pool.query checks out that way", async () => {
    const pool = createFakePool(2);
    instrumentPgPoolWait(pool as never);
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(
      collector,
      () =>
        new Promise<void>((resolve) => {
          pool.connect((_err, client) => {
            expect(client).toBeDefined();
            resolve();
          });
        })
    );

    expect(collector.poolTotals().poolCheckoutCount).toBe(1);
  });

  test("stays out of the way outside a tracked request", async () => {
    const pool = createFakePool(2);
    instrumentPgPoolWait(pool as never);
    await expect(pool.connect() as Promise<unknown>).resolves.toBeDefined();
  });

  test("refuses to double-count when applied twice to the same pool", async () => {
    const pool = createFakePool(2);
    instrumentPgPoolWait(pool as never);
    instrumentPgPoolWait(pool as never);
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, async () => {
      await (pool.connect() as Promise<unknown>);
    });

    expect(collector.poolTotals().poolCheckoutCount).toBe(1);
  });
});
