import { describe, expect, test } from "bun:test";

import {
  runRecordedOperation,
  SOFT_DELETE_REWRITE_MARKER,
  SOFT_DELETE_REWRITES,
} from "../src/prisma/runRecordedOperation";
import {
  createQueryStatsCollector,
  getActiveQueryStatsCollector,
  mergeQueryIntervalWallMs,
  type QueryRecord,
  runOutsideQueryStats,
  runWithQueryStats,
} from "../src/core/collector";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const recordedActions = (
  collector: ReturnType<typeof createQueryStatsCollector>
): string[] =>
  collector.queries.map((query) => `${query.model}.${query.action}`).sort();

describe("query-stats recording of soft-delete operation rewrites", () => {
  /**
   * Simulates the patched `prisma-extension-soft-delete` `operationChanged`
   * branch: the outer operation's implementation re-issues the rewritten
   * action as a fresh top-level client call whose args root carries
   * `SOFT_DELETE_REWRITE_MARKER` naming the original operation (see
   * `patches/prisma-extension-soft-delete@2.0.1.patch`). The re-issued call
   * passes back through the query-stats extension (i.e. back through
   * `runRecordedOperation`). Prisma 7 invokes that re-entrant callback without
   * the caller's `AsyncLocalStorage` context and strips symbol keys between
   * callbacks, which is why the pairing signal is a string arg — string args
   * flow through hops verbatim.
   */
  const softDeleteRewrittenCall = <T>(
    model: string,
    outerAction: string,
    run: () => Promise<T>
  ): Promise<T> =>
    runRecordedOperation({
      model,
      operation: SOFT_DELETE_REWRITES[outerAction],
      args: {
        where: { id: "rewritten" },
        [SOFT_DELETE_REWRITE_MARKER]: outerAction,
      },
      run,
    });

  test("a soft-delete findUnique rewrite records one query, not two", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      runRecordedOperation({
        model: "User",
        operation: "findUnique",
        args: { where: { id: "user_1" } },
        run: () =>
          softDeleteRewrittenCall("User", "findUnique", async () => {
            await tick();
            return null;
          }),
      })
    );

    expect(collector.queries).toHaveLength(1);
    expect(collector.queries[0].model).toBe("User");
    expect(collector.queries[0].action).toBe("findUnique");
    expect(collector.totals().queryCount).toBe(1);
  });

  test("every rewrite pair is suppressed", async () => {
    for (const outerAction of Object.keys(SOFT_DELETE_REWRITES)) {
      const collector = createQueryStatsCollector(Date.now());

      await runWithQueryStats(collector, () =>
        runRecordedOperation({
          model: "Feature",
          operation: outerAction,
          args: { where: { id: "feature_1" } },
          run: () =>
            softDeleteRewrittenCall("Feature", outerAction, async () => null),
        })
      );

      expect(collector.totals().queryCount).toBe(1);
      expect(collector.queries[0].action).toBe(outerAction);
    }
  });

  test("outer duration spans the rewritten inner call", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      runRecordedOperation({
        model: "User",
        operation: "findUnique",
        args: { where: { id: "user_1" } },
        run: () =>
          softDeleteRewrittenCall("User", "findUnique", async () => {
            await new Promise<void>((resolve) => setTimeout(resolve, 20));
            return null;
          }),
      })
    );

    expect(collector.queries).toHaveLength(1);
    expect(collector.queries[0].durationMs).toBeGreaterThanOrEqual(15);
  });

  test("the marker is stripped from args before the operation runs", async () => {
    const collector = createQueryStatsCollector(Date.now());
    const args: Record<string, unknown> = {
      where: { id: "user_1" },
      [SOFT_DELETE_REWRITE_MARKER]: "findUnique",
    };

    await runWithQueryStats(collector, () =>
      runRecordedOperation({
        model: "User",
        operation: "findFirst",
        args,
        run: async () => {
          // By the time the operation executes (and would reach Prisma's arg
          // validation), the transport marker must be gone.
          expect(SOFT_DELETE_REWRITE_MARKER in args).toBe(false);
          return null;
        },
      })
    );

    expect(SOFT_DELETE_REWRITE_MARKER in args).toBe(false);
  });

  test("the marker is stripped even when no collector is active", async () => {
    const args: Record<string, unknown> = {
      where: { id: "user_1" },
      [SOFT_DELETE_REWRITE_MARKER]: "findUnique",
    };

    await runRecordedOperation({
      model: "User",
      operation: "findFirst",
      args,
      run: async () => null,
    });

    expect(SOFT_DELETE_REWRITE_MARKER in args).toBe(false);
  });

  test("an unrelated same-model findFirst racing an un-rewritten findUnique is still recorded", async () => {
    const collector = createQueryStatsCollector(Date.now());

    // The racy-pairing scenario: a findUnique that soft-delete does NOT
    // rewrite (e.g. compound-unique pass-through) is held in flight while an
    // unrelated findFirst on the same model starts and completes. Pairing by
    // (model, action) counters would cross-pair and wrongly suppress the
    // findFirst; marker pairing must record both.
    let releaseFindUnique = () => {};
    const findUniqueGate = new Promise<void>((resolve) => {
      releaseFindUnique = resolve;
    });

    await runWithQueryStats(collector, () =>
      Promise.all([
        runRecordedOperation({
          model: "User",
          operation: "findUnique",
          args: { where: { id: "user_1" } },
          run: async () => {
            await findUniqueGate;
            return null;
          },
        }),
        (async () => {
          await tick();
          await runRecordedOperation({
            model: "User",
            operation: "findFirst",
            args: { where: { email: "unrelated@example.com" } },
            run: async () => null,
          });
          releaseFindUnique();
        })(),
      ])
    );

    expect(recordedActions(collector)).toEqual([
      "User.findFirst",
      "User.findUnique",
    ]);
  });

  test("an unrelated findFirst racing a rewritten findUnique records while the rewrite stays suppressed", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      Promise.all([
        runRecordedOperation({
          model: "User",
          operation: "findUnique",
          args: { where: { id: "user_1" } },
          run: async () => {
            // Let the unrelated findFirst start before the rewrite arrives.
            await tick();
            return softDeleteRewrittenCall(
              "User",
              "findUnique",
              async () => null
            );
          },
        }),
        runRecordedOperation({
          model: "User",
          operation: "findFirst",
          args: { where: { email: "unrelated@example.com" } },
          run: async () => {
            await tick();
            await tick();
            return null;
          },
        }),
      ])
    );

    expect(recordedActions(collector)).toEqual([
      "User.findFirst",
      "User.findUnique",
    ]);
  });

  test("nested non-rewrite queries from downstream extensions are recorded", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      // Compliance-checks style: an updateMany whose extension handler issues
      // its own prefetch findMany before the write goes through.
      runRecordedOperation({
        model: "CredentialInstance",
        operation: "updateMany",
        args: { where: { orgId: "org_1" }, data: {} },
        run: async () => {
          await runRecordedOperation({
            model: "CredentialInstance",
            operation: "findMany",
            args: { where: { orgId: "org_1" } },
            run: tick,
          });
          await tick();
        },
      })
    );

    expect(recordedActions(collector)).toEqual([
      "CredentialInstance.findMany",
      "CredentialInstance.updateMany",
    ]);
  });

  test("an unmarked rewrite-paired action nested under a rewritable operation is recorded", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      // delete -> update is a rewrite pair, but this update carries no marker
      // (a real nested query from a downstream extension), so it records.
      runRecordedOperation({
        model: "Organization",
        operation: "delete",
        args: { where: { id: "org_1" } },
        run: () =>
          runRecordedOperation({
            model: "Organization",
            operation: "update",
            args: { where: { id: "org_1" }, data: {} },
            run: tick,
          }),
      })
    );

    expect(recordedActions(collector)).toEqual([
      "Organization.delete",
      "Organization.update",
    ]);
  });

  test("a marker naming a non-matching operation does not suppress", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      // Defensive: a marker claiming to be a rewrite of findUnique arriving on
      // an operation that is not findUnique's rewrite must record (and still
      // be stripped).
      runRecordedOperation({
        model: "User",
        operation: "findMany",
        args: {
          where: { id: "user_1" },
          [SOFT_DELETE_REWRITE_MARKER]: "findUnique",
        },
        run: async () => null,
      })
    );

    expect(recordedActions(collector)).toEqual(["User.findMany"]);
  });

  test("a nested recorded operation's own rewrite is still suppressed", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      // Outer updateMany -> nested extension findUnique (recorded) whose own
      // soft-delete rewrite to findFirst must not record a third entry.
      runRecordedOperation({
        model: "CredentialInstance",
        operation: "updateMany",
        args: { where: { orgId: "org_1" }, data: {} },
        run: () =>
          runRecordedOperation({
            model: "License",
            operation: "findUnique",
            args: { where: { id: "license_1" } },
            run: () => softDeleteRewrittenCall("License", "findUnique", tick),
          }),
      })
    );

    expect(recordedActions(collector)).toEqual([
      "CredentialInstance.updateMany",
      "License.findUnique",
    ]);
  });

  test("concurrent rewritten findUniques each record exactly once", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      Promise.all(
        ["user_1", "user_2", "user_3"].map((id) =>
          runRecordedOperation({
            model: "User",
            operation: "findUnique",
            args: { where: { id } },
            run: () => softDeleteRewrittenCall("User", "findUnique", tick),
          })
        )
      )
    );

    expect(collector.totals().queryCount).toBe(3);
    expect(
      collector.queries.every((query) => query.action === "findUnique")
    ).toBe(true);
  });

  test("rewrites are suppressed even when the inner callback loses ALS context", async () => {
    const collector = createQueryStatsCollector(Date.now());

    await runWithQueryStats(collector, () =>
      runRecordedOperation({
        model: "User",
        operation: "findUnique",
        args: { where: { id: "user_1" } },
        run: () =>
          // Prisma 7 runs the re-issued call's extension callback without the
          // caller's per-operation ALS context. The collector store itself
          // still wraps the whole request, and the marker rides on the args,
          // so pairing survives any loss of caller context.
          new Promise((resolve, reject) => {
            setTimeout(() => {
              softDeleteRewrittenCall(
                "User",
                "findUnique",
                async () => null
              ).then(resolve, reject);
            }, 0);
          }),
      })
    );

    expect(collector.totals().queryCount).toBe(1);
    expect(collector.queries[0].action).toBe("findUnique");
  });
});

describe("query-stats collector recording", () => {
  test("record rounds and clamps offsets and durations", () => {
    const collector = createQueryStatsCollector(1_000);

    collector.record({
      model: "User",
      action: "findMany",
      startOffsetMs: -3.4,
      durationMs: 12.6,
    });

    expect(collector.queries[0]).toEqual({
      model: "User",
      action: "findMany",
      startOffsetMs: 0,
      durationMs: 13,
    });
  });

  test("totals sums recorded durations", () => {
    const collector = createQueryStatsCollector(0);

    collector.record({
      model: "User",
      action: "findMany",
      startOffsetMs: 0,
      durationMs: 10,
    });
    collector.record({
      model: null,
      action: "$queryRaw",
      startOffsetMs: 12,
      durationMs: 5,
    });

    // The two queries do not overlap ([0,10) and [12,17)), so wall-clock
    // coverage equals the summed duration here.
    expect(collector.totals()).toEqual({
      queryCount: 2,
      dbTotalMs: 15,
      dbWallMs: 15,
    });
  });

  test("totals on an empty collector are all zero", () => {
    expect(createQueryStatsCollector(0).totals()).toEqual({
      queryCount: 0,
      dbTotalMs: 0,
      dbWallMs: 0,
    });
  });

  test("totals report merged wall time for concurrent fan-out", () => {
    const collector = createQueryStatsCollector(0);

    // Mirrors `resolveFacetedCounts`: 5 counts issued together under a bounded
    // Promise.all pool, each ~100ms. Summing durations claims 500ms of DB time
    // for what was really ~100ms of request latency.
    for (let i = 0; i < 5; i++) {
      collector.record({
        model: "EmployeeCertification",
        action: "count",
        startOffsetMs: i,
        durationMs: 100,
      });
    }

    expect(collector.totals()).toEqual({
      queryCount: 5,
      dbTotalMs: 500,
      dbWallMs: 104,
    });
  });
});

describe("mergeQueryIntervalWallMs", () => {
  const query = (startOffsetMs: number, durationMs: number): QueryRecord => ({
    model: "User",
    action: "findMany",
    startOffsetMs,
    durationMs,
  });

  test("returns 0 with no queries", () => {
    expect(mergeQueryIntervalWallMs([])).toBe(0);
  });

  test("counts a single query once", () => {
    expect(mergeQueryIntervalWallMs([query(5, 20)])).toBe(20);
  });

  test("collapses partially overlapping intervals", () => {
    // [0,10) and [5,20) -> covered [0,20). Summed duration would be 25.
    expect(mergeQueryIntervalWallMs([query(0, 10), query(5, 15)])).toBe(20);
  });

  test("collapses a fully contained interval into its parent", () => {
    // [10,20) sits inside [0,100). Summed duration would be 110.
    expect(mergeQueryIntervalWallMs([query(0, 100), query(10, 10)])).toBe(100);
  });

  test("merges exactly adjacent intervals without double counting", () => {
    // [0,10) then [10,20) touch at 10 -> one covered span of 20.
    expect(mergeQueryIntervalWallMs([query(0, 10), query(10, 10)])).toBe(20);
  });

  test("excludes gaps where no query was in flight", () => {
    // [0,10) and [20,30): 20ms covered, not the 30ms span to the last end.
    expect(mergeQueryIntervalWallMs([query(0, 10), query(20, 10)])).toBe(20);
  });

  test("is order-independent for out-of-order records", () => {
    const ordered = [query(0, 10), query(5, 15), query(40, 10)];
    const shuffled = [ordered[2], ordered[0], ordered[1]];

    expect(mergeQueryIntervalWallMs(shuffled)).toBe(
      mergeQueryIntervalWallMs(ordered)
    );
    expect(mergeQueryIntervalWallMs(shuffled)).toBe(30);
  });

  test("ignores zero-length and negative-duration intervals", () => {
    expect(mergeQueryIntervalWallMs([query(0, 0), query(5, -3)])).toBe(0);
    expect(mergeQueryIntervalWallMs([query(0, 10), query(3, 0)])).toBe(10);
  });

  test("clamps negative start offsets to the request start", () => {
    expect(mergeQueryIntervalWallMs([query(-5, 10)])).toBe(10);
  });

  test("merges nested concurrent groups separated by a gap", () => {
    // Group A: [0,50) with [10,30) inside. Group B: [80,120) with [90,140).
    // Covered = 50 + 60 = 110; summed duration = 50 + 20 + 40 + 50 = 160.
    const queries = [query(0, 50), query(10, 20), query(80, 40), query(90, 50)];

    expect(mergeQueryIntervalWallMs(queries)).toBe(110);
  });
});

describe("runOutsideQueryStats detaches background work", () => {
  const record = (
    collector: ReturnType<typeof createQueryStatsCollector>,
    action: string
  ): void => {
    const active = getActiveQueryStatsCollector();
    active?.record({
      model: "UserLastActive",
      action,
      startOffsetMs: 0,
      durationMs: 1,
    });
    // Referenced so the helper reads naturally at the call sites below.
    void collector;
  };

  test("a call made inside runOutsideQueryStats records nothing", () => {
    const collector = createQueryStatsCollector(Date.now());

    runWithQueryStats(collector, () => {
      record(collector, "findFirst");
      runOutsideQueryStats(() => {
        record(collector, "update");
      });
    });

    expect(recordedActions(collector)).toEqual(["UserLastActive.findFirst"]);
    expect(collector.totals().queryCount).toBe(1);
  });

  test("detachment survives awaits, which is what the void-ed chain does", async () => {
    const collector = createQueryStatsCollector(Date.now());

    let detached: Promise<void> = Promise.resolve();
    runWithQueryStats(collector, () => {
      detached = runOutsideQueryStats(async () => {
        // The store propagates across awaits, so a chain that only exits once
        // at creation must stay exited for every later hop.
        await tick();
        record(collector, "update");
        await tick();
        record(collector, "create");
      });
    });
    await detached;

    expect(collector.totals().queryCount).toBe(0);
  });

  test("recording still works after the detached block returns", () => {
    const collector = createQueryStatsCollector(Date.now());

    runWithQueryStats(collector, () => {
      runOutsideQueryStats(() => {
        record(collector, "update");
      });
      record(collector, "findFirst");
    });

    expect(recordedActions(collector)).toEqual(["UserLastActive.findFirst"]);
  });

  test("is a no-op rather than a throw when no collector is active", () => {
    expect(() => runOutsideQueryStats(() => "ok")).not.toThrow();
    expect(runOutsideQueryStats(() => "ok")).toBe("ok");
    expect(getActiveQueryStatsCollector()).toBeUndefined();
  });
});

describe("connection checkout totals", () => {
  test("keeps queue contention and connection setup in separate buckets", () => {
    const collector = createQueryStatsCollector(Date.now());

    collector.recordPoolCheckout({ kind: "queued", waitMs: 120.4 });
    collector.recordPoolCheckout({ kind: "queued", waitMs: 40.2 });
    collector.recordPoolCheckout({ kind: "created", waitMs: 450.6 });
    collector.recordPoolCheckout({ kind: "idle", waitMs: 0.3 });

    expect(collector.poolTotals()).toEqual({
      poolCheckoutCount: 4,
      poolQueuedCount: 2,
      poolQueueWaitMs: 161,
      poolQueueWaitMaxMs: 120,
      poolCreatedCount: 1,
      poolConnectMs: 451,
    });
  });

  test("reports a max alongside the sum so one bad checkout cannot be averaged away", () => {
    const collector = createQueryStatsCollector(Date.now());

    for (const waitMs of [1, 1, 1, 900]) {
      collector.recordPoolCheckout({ kind: "queued", waitMs });
    }

    expect(collector.poolTotals().poolQueueWaitMaxMs).toBe(900);
  });

  test("clamps a nonsensical duration rather than poisoning a capacity decision", () => {
    const collector = createQueryStatsCollector(Date.now());

    collector.recordPoolCheckout({ kind: "queued", waitMs: -5 });
    collector.recordPoolCheckout({ kind: "queued", waitMs: Number.NaN });

    expect(collector.poolTotals().poolQueueWaitMs).toBe(0);
    expect(collector.poolTotals().poolQueuedCount).toBe(2);
  });

  test("starts every request at zero rather than inheriting another request's wait", () => {
    const first = createQueryStatsCollector(Date.now());
    first.recordPoolCheckout({ kind: "queued", waitMs: 500 });

    expect(createQueryStatsCollector(Date.now()).poolTotals()).toEqual({
      poolCheckoutCount: 0,
      poolQueuedCount: 0,
      poolQueueWaitMs: 0,
      poolQueueWaitMaxMs: 0,
      poolCreatedCount: 0,
      poolConnectMs: 0,
    });
  });
});

describe("raw operations record a label", () => {
  test("a raw query records what its SQL does; a model query records none", async () => {
    const collector = createQueryStatsCollector(Date.now());
    await runWithQueryStats(collector, async () => {
      await runRecordedOperation({
        model: null,
        operation: "$queryRaw",
        args: [['SELECT id FROM "License" WHERE "orgId" = ', ""], "org_1"],
        run: async () => [],
      });
      await runRecordedOperation({
        model: "Tag",
        operation: "findMany",
        args: {},
        run: async () => [],
      });
    });

    expect(collector.queries.map((query) => query.label)).toEqual([
      "SELECT License",
      undefined,
    ]);
  });
});
