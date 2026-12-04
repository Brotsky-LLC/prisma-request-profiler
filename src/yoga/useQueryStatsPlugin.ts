import type { Plugin } from "graphql-yoga";
import {
  createChildQueryStatsCollector,
  createQueryStatsCollector,
  getActiveQueryStatsCollector,
  type QueryRecord,
  runWithQueryStats,
} from "../core/collector";
import type { PoolWaitTotals } from "../core/poolWaitTotals";
import {
  buildQueryStatsByModel,
  type QueryStatsByModel,
} from "./buildQueryStatsByModel";
import type { GraphqlServerPhases } from "./graphqlServerPhases.types";
import type { GraphqlSetupStats } from "./graphqlSetupStats.types";

/**
 * Shape attached to `extensions.debug.queryStats` on the GraphQL response and
 * read by the Apollo link and the panel. Kept small and serialisable.
 */
export type GraphqlQueryStats = {
  operationName: string | null;
  prismaQueryCount: number;
  dbTotalMs: number;
  /** Merged wall-clock DB coverage. Prefer this for ranking slowness. */
  dbWallMs: number;
  requestTotalMs: number;
  /** Per-model aggregate; raw SQL split by label. */
  byModel: QueryStatsByModel;
  /** Full per-query list, in completion order. */
  queries: QueryRecord[];
  /**
   * This operation's context build: step timings plus the Prisma queries it
   * ran, which the totals above exclude. Present when the context was built
   * with `runContextSetupWithStats`.
   */
  setup?: GraphqlSetupStats & {
    byModel: QueryStatsByModel;
  };
  /** Server phases before the first resolver, when the caller supplies them. */
  serverPhases?: GraphqlServerPhases;
};

/** What one finished operation cost, handed to `onOperationDone`. */
export type OperationDbMetrics = {
  operationName: string | null;
  prismaQueryCount: number;
  /** Every query the HTTP request has run so far, including batched siblings. */
  requestPrismaQueryCount: number;
  dbTotalMs: number;
  dbWallMs: number;
  requestTotalMs: number;
  byModel: QueryStatsByModel;
  setupStats?: GraphqlSetupStats;
  /** What this operation paid to obtain pooled connections. */
  poolTotals: PoolWaitTotals;
};

export type QueryStatsPluginOptions<TContext> = {
  /**
   * Whether this request may receive `extensions.debug.queryStats`. Defaults
   * to "outside production only". In production, limit it to admins: the
   * payload names your models and how long each query took.
   */
  canExposeStats?: (context: TContext | undefined) => boolean;
  /**
   * Called once per finished operation, for a log line or an APM span tag.
   * Runs whether or not the stats are exposed to the client.
   */
  onOperationDone?: (
    metrics: OperationDbMetrics,
    context: TContext | undefined
  ) => void;
  /** Server phases (cold start, schema build) to attach, if you track them. */
  getServerPhases?: () => GraphqlServerPhases | undefined;
};

type ContextWithSetupStats = { setupStats?: GraphqlSetupStats };

const defaultCanExposeStats = (): boolean =>
  process.env.NODE_ENV !== "production";

/**
 * GraphQL Yoga plugin that summarises the Prisma queries executed during each
 * operation, using the query-stats collector the Prisma extension records
 * into.
 *
 * - Each operation gets its own child collector, so in a batched POST every
 *   operation counts only its own queries while the request-wide collector
 *   stays complete.
 * - When no request collector is active (you did not wrap the handler in
 *   `runWithQueryStats`), one is started at the first operation, so the
 *   plugin works on its own; wrap the handler to also capture queries made
 *   while building the context.
 * - On completion it calls `onOperationDone` and, when `canExposeStats`
 *   allows, attaches `extensions.debug.queryStats` to the response.
 *
 * Subscriptions do not run through `onExecute`, so long-lived streams are
 * excluded. Incremental delivery (`@defer` / `@stream`) results are skipped.
 */
export const createQueryStatsPlugin = <
  TContext extends object = object,
>(
  options: QueryStatsPluginOptions<TContext> = {}
): Plugin<TContext> => {
  const canExposeStats = options.canExposeStats ?? defaultCanExposeStats;

  return {
    onExecute({ args, executeFn, setExecuteFn }) {
      const context = args.contextValue as TContext | undefined;
      const operationName = args.operationName ?? null;
      const requestCollector =
        getActiveQueryStatsCollector() ?? createQueryStatsCollector(Date.now());
      const operationCollector =
        createChildQueryStatsCollector(requestCollector);
      setExecuteFn((executionArgs) =>
        runWithQueryStats(operationCollector, () => executeFn(executionArgs))
      );

      return {
        onExecuteDone({ result, setResult }) {
          if (
            result == null ||
            typeof result !== "object" ||
            Symbol.asyncIterator in result
          ) {
            return;
          }

          const collector = operationCollector;
          const { queryCount, dbTotalMs, dbWallMs } = collector.totals();
          const requestTotalMs = Date.now() - collector.startedAt;
          const setupStats = (context as ContextWithSetupStats | undefined)
            ?.setupStats;

          options.onOperationDone?.(
            {
              operationName,
              prismaQueryCount: queryCount,
              requestPrismaQueryCount: requestCollector.totals().queryCount,
              dbTotalMs,
              dbWallMs,
              requestTotalMs,
              byModel: buildQueryStatsByModel(collector.queries, {
                splitRawByLabel: false,
              }),
              setupStats,
              poolTotals: collector.poolTotals(),
            },
            context
          );

          if (!canExposeStats(context)) return;

          const serverPhases = options.getServerPhases?.();
          const stats: GraphqlQueryStats = {
            operationName,
            prismaQueryCount: queryCount,
            dbTotalMs,
            dbWallMs,
            requestTotalMs,
            byModel: buildQueryStatsByModel(collector.queries, {
              splitRawByLabel: true,
            }),
            // Snapshot by value: the live array keeps growing if a detached
            // query lands after this point, and the count above would then
            // disagree with the list in the same payload.
            queries: [...collector.queries],
            ...(setupStats
              ? {
                  setup: {
                    ...setupStats,
                    byModel: buildQueryStatsByModel(setupStats.queries, {
                      splitRawByLabel: true,
                    }),
                  },
                }
              : {}),
            ...(serverPhases ? { serverPhases } : {}),
          };

          const existingExtensions = result.extensions ?? {};
          const existingDebug =
            (existingExtensions as { debug?: Record<string, unknown> }).debug ??
            {};

          setResult({
            ...result,
            extensions: {
              ...existingExtensions,
              debug: { ...existingDebug, queryStats: stats },
            },
          });
        },
      };
    },
  };
};
