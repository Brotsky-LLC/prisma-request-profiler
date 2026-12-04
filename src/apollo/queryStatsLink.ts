import { ApolloLink, Observable } from "@apollo/client";
import { getMainDefinition } from "@apollo/client/utilities";
import type { OperationDefinitionNode } from "graphql";
import {
  beginQueryStats,
  type QueryStatRecord,
  type QueryStatsServerPhases,
  type QueryStatsSetup,
  resolveQueryStats,
} from "./queryStatsStore";

/** Server payload shape from `extensions.debug.queryStats`. */
type ServerQueryStats = {
  prismaQueryCount?: number;
  dbTotalMs?: number;
  dbWallMs?: number;
  requestTotalMs?: number;
  queries?: QueryStatRecord[];
  setup?: QueryStatsSetup;
  serverPhases?: QueryStatsServerPhases;
};

const readQueryStats = (result: unknown): ServerQueryStats | null => {
  const extensions = (result as { extensions?: unknown } | null)?.extensions;
  const debug = (extensions as { debug?: unknown } | undefined)?.debug;
  const queryStats = (debug as { queryStats?: unknown } | undefined)
    ?.queryStats;
  return queryStats ? (queryStats as ServerQueryStats) : null;
};

/** Join the messages of any GraphQL errors carried on a response payload. */
const readResultErrorMessage = (result: unknown): string | null => {
  const errors = (result as { errors?: unknown } | null)?.errors;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const messages = errors
    .map((error) => (error as { message?: unknown })?.message)
    .filter((message): message is string => typeof message === "string");
  return messages.length > 0 ? messages.join("; ") : "GraphQL error";
};

/** Best-effort human-readable message for a network/link error. */
const readNetworkErrorMessage = (error: unknown): string => {
  if (error instanceof Error && error.message) return error.message;
  const message = (error as { message?: unknown })?.message;
  return typeof message === "string" && message.length > 0
    ? message
    : "Network error";
};

/**
 * Apollo link that captures each GraphQL operation's lifecycle for the debug
 * bar's "DB Queries" tab: it opens a `pending` entry via {@link beginQueryStats}
 * when the operation starts, then settles it to `success` (merging the per-
 * operation DB stats from `extensions.debug.queryStats`) or `error` (with the
 * GraphQL or network failure message) via {@link resolveQueryStats}.
 *
 * Subscriptions are passed through untracked — they are long-lived streams, not
 * request/response operations, and would otherwise sit `pending` indefinitely.
 *
 * Deliberately independent of the dev-only `loggerLink` so admins in production
 * (who can open the debug bar) still receive live stats. No-op on the server.
 */
export const createQueryStatsLink = (): ApolloLink | null => {
  if (typeof window === "undefined") return null;

  return new ApolloLink((operation, forward) => {
    const def = getMainDefinition(operation.query) as OperationDefinitionNode;
    const operationType = def.operation.toUpperCase();

    if (operationType === "SUBSCRIPTION") return forward(operation);

    const operationName = operation.operationName || "(anonymous)";
    const variables = operation.variables ?? {};

    return new Observable((observer) => {
      const id = beginQueryStats({ operationName, operationType, variables });

      const subscription = forward(operation).subscribe({
        next: (result) => {
          const stats = readQueryStats(result);
          const errorMessage = readResultErrorMessage(result);
          resolveQueryStats(id, {
            status: errorMessage ? "error" : "success",
            requestTotalMs: stats?.requestTotalMs ?? 0,
            prismaQueryCount: stats?.prismaQueryCount ?? 0,
            dbTotalMs: stats?.dbTotalMs ?? 0,
            // Older servers omit dbWallMs; use their summed metric as the
            // safest compatible ranking value until the deployment catches up.
            dbWallMs: stats?.dbWallMs ?? stats?.dbTotalMs ?? 0,
            queries: stats?.queries ?? [],
            setup: stats?.setup,
            serverPhases: stats?.serverPhases,
            errorMessage: errorMessage ?? undefined,
          });
          observer.next(result);
        },
        error: (error) => {
          resolveQueryStats(id, {
            status: "error",
            errorMessage: readNetworkErrorMessage(error),
          });
          observer.error(error);
        },
        complete: () => observer.complete(),
      });

      return () => subscription.unsubscribe();
    });
  });
};
