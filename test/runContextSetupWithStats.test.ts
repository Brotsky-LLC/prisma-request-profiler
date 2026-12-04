import { describe, expect, test } from "bun:test";
import { runContextSetupWithStats } from "../src/yoga/runContextSetupWithStats";
import type { GraphqlSetupStats } from "../src/yoga/graphqlSetupStats.types";

type GqlContext = { setupStats?: GraphqlSetupStats };
import {
  createQueryStatsCollector,
  getActiveQueryStatsCollector,
  runWithQueryStats,
} from "../src/core/collector";
import { timeSetupStep } from "../src/core/setupStepTimer";

const recordQuery = (model: string, durationMs: number) =>
  getActiveQueryStatsCollector()?.record({
    model,
    action: "findUnique",
    startOffsetMs: 0,
    durationMs,
  });

const buildContext = (model: string) => async () => {
  await timeSetupStep("actorUser", async () => {
    recordQuery(model, 4);
  });
  return {} as GqlContext;
};

describe("runContextSetupWithStats", () => {
  test("attaches setup queries and steps to the context", async () => {
    const requestCollector = createQueryStatsCollector(Date.now());
    const ctx = await runWithQueryStats(requestCollector, () =>
      runContextSetupWithStats(buildContext("User"))
    );
    expect(ctx.setupStats?.queryCount).toBe(1);
    expect(ctx.setupStats?.dbTotalMs).toBe(4);
    expect(ctx.setupStats?.queries[0]?.model).toBe("User");
    expect(ctx.setupStats?.steps).toHaveProperty("actorUser");
    // The request-wide collector still counts setup queries.
    expect(requestCollector.totals().queryCount).toBe(1);
  });

  test("keeps batched operations' setup apart", async () => {
    const requestCollector = createQueryStatsCollector(Date.now());
    const [first, second] = await runWithQueryStats(requestCollector, () =>
      Promise.all([
        runContextSetupWithStats(buildContext("User")),
        runContextSetupWithStats(buildContext("ImpersonationSession")),
      ])
    );
    expect(first.setupStats?.queries.map((q) => q.model)).toEqual(["User"]);
    expect(second.setupStats?.queries.map((q) => q.model)).toEqual([
      "ImpersonationSession",
    ]);
    // Each operation gets its own build time, not the batch's first one.
    expect(typeof first.setupStats?.contextBuildMs).toBe("number");
    expect(typeof second.setupStats?.contextBuildMs).toBe("number");
    expect(requestCollector.totals().queryCount).toBe(2);
  });

  test("still records steps outside a tracked request", async () => {
    const ctx = await runContextSetupWithStats(buildContext("User"));
    expect(ctx.setupStats?.queryCount).toBe(0);
    expect(ctx.setupStats?.steps).toHaveProperty("actorUser");
  });
});
