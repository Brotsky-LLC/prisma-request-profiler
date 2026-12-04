import type {
  QueryRecord,
  QueryStatsTotals,
} from "../core/collector";
import type { SetupStepTimings } from "../core/setupStepTimer";

/**
 * What one GraphQL operation's request setup (`createContext`) cost, captured
 * before the first resolver runs. The operation's own
 * `prismaQueryCount` / `dbWallMs` never include these queries, which is why a
 * badge poll could show "1 query, 3 ms" and still take 300 ms.
 */
export type GraphqlSetupStats = QueryStatsTotals & {
  /**
   * Wall-clock ms this operation's own context build took. The cold-start
   * `createContextMs` is request-wide (first context to finish in a batch),
   * so the debug bar reads this one.
   */
  contextBuildMs: number;
  /** Wall-clock ms per setup step; steps nest, so do not sum them. */
  steps: SetupStepTimings;
  /** The setup queries, in completion order, offsets from request start. */
  queries: QueryRecord[];
};
