import {
  createChildQueryStatsCollector,
  getActiveQueryStatsCollector,
  runWithQueryStats,
} from "../core/collector";
import {
  createSetupStepRecorder,
  runWithSetupSteps,
} from "../core/setupStepTimer";
import type { GraphqlSetupStats } from "./graphqlSetupStats.types";

/**
 * Build one operation's GraphQL context while recording what that setup cost:
 * its own Prisma queries (a child of the request collector, so request-wide
 * totals stay complete) and the wall-clock time of each step timed with
 * `timeSetupStep`.
 *
 * Yoga builds a separate context for every operation in a batched POST, so
 * each gets its own child collector and recorder; siblings never mix. The
 * result lands on `ctx.setupStats` for the query-stats plugin. Timing only:
 * this adds no database or Redis call.
 *
 * @example
 * ```ts
 * import { expect, test } from "bun:test";
 * import { runContextSetupWithStats } from "./runContextSetupWithStats";
 *
 * test("attaches setup stats to the built context", async () => {
 *   const ctx = await runContextSetupWithStats(async () => ({}) as never);
 *   expect(ctx.setupStats?.queryCount).toBe(0);
 * });
 * ```
 */
export const runContextSetupWithStats = async <
  TContext extends { setupStats?: GraphqlSetupStats },
>(
  build: () => Promise<TContext>
): Promise<TContext> => {
  const recorder = createSetupStepRecorder();
  const requestCollector = getActiveQueryStatsCollector();
  const setupCollector = requestCollector
    ? createChildQueryStatsCollector(requestCollector)
    : undefined;
  const timedBuild = () => runWithSetupSteps(recorder, build);
  const startedAt = performance.now();

  const ctx = await (setupCollector
    ? runWithQueryStats(setupCollector, timedBuild)
    : timedBuild());

  const totals = setupCollector?.totals() ?? {
    queryCount: 0,
    dbTotalMs: 0,
    dbWallMs: 0,
  };
  ctx.setupStats = {
    ...totals,
    contextBuildMs: Math.round(performance.now() - startedAt),
    steps: recorder.snapshot(),
    queries: setupCollector ? [...setupCollector.queries] : [],
  };
  return ctx;
};
