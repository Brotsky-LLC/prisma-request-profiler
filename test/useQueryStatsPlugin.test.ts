import { describe, expect, test } from "bun:test";
import {
  createQueryStatsCollector,
  getActiveQueryStatsCollector,
  runWithQueryStats,
} from "../src/core/collector";
import {
  createQueryStatsPlugin,
  type GraphqlQueryStats,
  type OperationDbMetrics,
  type QueryStatsPluginOptions,
} from "../src/yoga/useQueryStatsPlugin";

type ExecuteFn = (args: unknown) => unknown;

interface OnExecuteDoneHooks {
  onExecuteDone: (payload: {
    result: unknown;
    setResult: (result: unknown) => void;
  }) => void;
}

const recordQueries = (model: string, count: number) => {
  const collector = getActiveQueryStatsCollector();
  for (let i = 0; i < count; i++) {
    collector?.record({ model, action: "findMany", startOffsetMs: 0, durationMs: 1 });
  }
};

/** Drives the plugin the way envelop does: onExecute, the execute fn, then onExecuteDone. */
const runOperation = (
  plugin: ReturnType<typeof createQueryStatsPlugin>,
  operationName: string,
  resolverWork: () => void,
  contextValue: unknown = undefined
): unknown => {
  let executeFn: ExecuteFn = () => {
    resolverWork();
    return { data: {} };
  };
  const hooks = plugin.onExecute?.({
    args: { operationName, contextValue },
    executeFn,
    setExecuteFn: (next: ExecuteFn) => {
      executeFn = next;
    },
  } as never) as unknown as OnExecuteDoneHooks;
  let finalResult = executeFn({});
  hooks.onExecuteDone({
    result: finalResult,
    setResult: (next) => {
      finalResult = next;
    },
  });
  return finalResult;
};

const collectMetrics = (extra: Partial<QueryStatsPluginOptions<object>> = {}) => {
  const seen: OperationDbMetrics[] = [];
  const plugin = createQueryStatsPlugin({
    onOperationDone: (metrics) => seen.push(metrics),
    ...extra,
  });
  return { plugin, seen };
};

describe("per-operation query stats", () => {
  test("each batched operation reports only its own queries", () => {
    const requestCollector = createQueryStatsCollector(Date.now());
    const { plugin, seen } = collectMetrics();

    runWithQueryStats(requestCollector, () => {
      recordQueries("User", 2); // context building, before any operation
      runOperation(plugin, "Small", () => recordQueries("Org", 3));
      runOperation(plugin, "Big", () => recordQueries("Employee", 5));
    });

    const [small, big] = seen;
    expect(small.operationName).toBe("Small");
    expect(small.prismaQueryCount).toBe(3);
    expect(small.byModel).toEqual({ Org: { count: 3, totalMs: 3 } });
    expect(small.requestPrismaQueryCount).toBe(5);
    expect(big.prismaQueryCount).toBe(5);
    expect(big.requestPrismaQueryCount).toBe(10);
    expect(requestCollector.totals().queryCount).toBe(10);
  });

  test("starts its own request collector when none is active", () => {
    const { plugin, seen } = collectMetrics();
    runOperation(plugin, "Standalone", () => recordQueries("Org", 2));
    expect(seen[0].prismaQueryCount).toBe(2);
  });

  test("passes the operation's setup stats through", () => {
    const { plugin, seen } = collectMetrics();
    const setupStats = {
      contextBuildMs: 130,
      steps: { actorUser: 120 },
      queryCount: 1,
      dbTotalMs: 6,
      dbWallMs: 6,
      queries: [{ model: "User", action: "findUnique", startOffsetMs: 0, durationMs: 6 }],
    };
    runOperation(plugin, "WithSetup", () => recordQueries("Org", 1), { setupStats });
    expect(seen[0].setupStats?.contextBuildMs).toBe(130);
  });

  test("attaches extensions.debug.queryStats only when allowed", () => {
    const allowed = createQueryStatsPlugin({ canExposeStats: () => true });
    const result = runOperation(allowed, "Shown", () => recordQueries("Org", 1)) as {
      extensions?: { debug?: { queryStats?: GraphqlQueryStats } };
    };
    expect(result.extensions?.debug?.queryStats?.prismaQueryCount).toBe(1);
    expect(result.extensions?.debug?.queryStats?.queries).toHaveLength(1);

    const denied = createQueryStatsPlugin({ canExposeStats: () => false });
    const hidden = runOperation(denied, "Hidden", () => recordQueries("Org", 1)) as {
      extensions?: unknown;
    };
    expect(hidden.extensions).toBeUndefined();
  });
});
