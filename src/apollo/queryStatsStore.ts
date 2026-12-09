/**
 * Client-side store for per-operation Prisma/DB query stats.
 *
 * The GraphQL server attaches `extensions.debug.queryStats` to responses (see
 * `src/app/api/graphql/useQueryStatsPlugin.ts`). The Apollo `queryStatsLink`
 * opens a `pending` entry when an operation starts and resolves it to `success`
 * (merging the DB stats payload) or `error` when it settles; the debug bar's
 * "DB Queries" tab subscribes via `useSyncExternalStore` to render a live feed
 * that now includes in-flight and failed requests, not just completed ones.
 *
 * This is a lightweight, module-scoped ring buffer with no external deps so it
 * can be shared between the Apollo link and React without a provider.
 */

/** A single timed Prisma operation, as reported by the server. */
export type QueryStatRecord = {
  model: string | null;
  action: string;
  /**
   * raw SQL only: what the statement does
   * (`SELECT License, Employee`) or the name its `/* label: … *\/` comment
   * gives it. Absent for model queries and from older servers.
   */
  label?: string;
  /**
   * Offset in ms from the operation's request start to when this query began.
   * Optional so responses from an older server (which omitted it) still render;
   * the waterfall falls back to a sequential layout when it is absent.
   */
  startOffsetMs?: number;
  durationMs: number;
};

/**
 * what the operation's request setup (`createContext`) cost
 * before its first resolver ran. Its queries are not in the entry's own
 * `prismaQueryCount` / `dbWallMs`.
 */
export type QueryStatsSetup = {
  /** This operation's own context build, ms (absent from older servers). */
  contextBuildMs?: number;
  /** Wall-clock ms per setup step; steps nest, so do not sum them. */
  steps: Record<string, number>;
  queryCount: number;
  dbTotalMs: number;
  dbWallMs: number;
  queries: QueryStatRecord[];
};

/**
 * server phases before the first resolver. Code load and schema
 * build are non-null only on a fresh server's first request.
 */
export type QueryStatsServerPhases = {
  isFirstRequestOnInstance: boolean;
  handlerToExecuteMs: number | null;
  schemaModuleEvalMs: number | null;
  toSchemaMs: number | null;
  createContextMs: number | null;
  contextToExecuteMs: number | null;
};

/**
 * Lifecycle state of a captured GraphQL operation:
 * - `pending`: in flight, no response yet.
 * - `success`: completed without GraphQL/network errors.
 * - `error`: failed with a GraphQL or network error (see `errorMessage`).
 */
export type QueryStatus = "pending" | "success" | "error";

/** One captured GraphQL operation with its DB query stats. */
export type QueryStatsEntry = {
  /** Monotonic id for stable React keys. */
  id: number;
  operationName: string;
  operationType: string;
  /** Request lifecycle state; drives the status pill in the DB Queries tab. */
  status: QueryStatus;
  requestTotalMs: number;
  prismaQueryCount: number;
  /** Sum of every Prisma query duration; concurrent work counts repeatedly. */
  dbTotalMs: number;
  /** Union of Prisma query intervals; concurrent work contributes once. */
  dbWallMs: number;
  queries: QueryStatRecord[];
  /** Request setup cost; absent from older servers. */
  setup?: QueryStatsSetup;
  /** Pre-resolver server phases; absent from older servers. */
  serverPhases?: QueryStatsServerPhases;
  /** The GraphQL operation's variables, as sent to the server. */
  variables: Record<string, unknown>;
  /** Human-readable failure reason; present only when `status` is `error`. */
  errorMessage?: string;
  /** `Date.now()` when the operation started on the client. */
  at: number;
  /** `Date.now()` when the operation settled; absent while `pending`. */
  completedAt?: number;
};

/** Input accepted by {@link beginQueryStats} to open a pending entry. */
export type QueryStatsBeginInput = {
  operationName: string;
  operationType: string;
  variables: Record<string, unknown>;
};

/** Patch accepted by {@link resolveQueryStats} to settle a pending entry. */
export type QueryStatsResolveInput = {
  status: "success" | "error";
  requestTotalMs?: number;
  prismaQueryCount?: number;
  dbTotalMs?: number;
  dbWallMs?: number;
  queries?: QueryStatRecord[];
  setup?: QueryStatsSetup;
  serverPhases?: QueryStatsServerPhases;
  errorMessage?: string;
};

const MAX_ENTRIES = 50;

type QueryStatsStoreState = {
  entries: QueryStatsEntry[];
  nextId: number;
  listeners: Set<() => void>;
};

const STORE_KEY = Symbol.for("@brotskyllc/prisma-request-profiler/queryStatsStore");

/**
 * The store lives on `globalThis`, not in module scope. The `./apollo` entry
 * (where the link writes) and the `./ui` and `./panel` entries (where the panel
 * reads) are separate bundles, and an app can also end up with two copies of
 * the package. Module-scope state would give each copy its own empty store, so
 * the panel would never see what the link recorded.
 */
const readStore = (): QueryStatsStoreState => {
  const holder = globalThis as typeof globalThis & {
    [STORE_KEY]?: QueryStatsStoreState;
  };
  holder[STORE_KEY] ??= { entries: [], nextId: 1, listeners: new Set() };
  return holder[STORE_KEY];
};

const emit = () => {
  for (const listener of readStore().listeners) listener();
};

/**
 * Open a `pending` entry for an operation that just started, newest first and
 * capped at {@link MAX_ENTRIES}. Returns the assigned id so the caller can later
 * settle it via {@link resolveQueryStats}.
 */
export const beginQueryStats = (input: QueryStatsBeginInput): number => {
  const store = readStore();
  const id = store.nextId++;
  const entry: QueryStatsEntry = {
    id,
    operationName: input.operationName,
    operationType: input.operationType,
    status: "pending",
    requestTotalMs: 0,
    prismaQueryCount: 0,
    dbTotalMs: 0,
    dbWallMs: 0,
    queries: [],
    variables: input.variables,
    at: Date.now(),
  };
  store.entries = [entry, ...store.entries].slice(0, MAX_ENTRIES);
  emit();
  return id;
};

/**
 * Settle a previously-opened pending entry to `success` or `error`, merging any
 * DB stats or error message. No-ops if the entry has already been evicted from
 * the ring buffer (e.g. a slow request that scrolled off after 50 newer ones).
 */
export const resolveQueryStats = (
  id: number,
  patch: QueryStatsResolveInput
): void => {
  const store = readStore();
  let changed = false;
  store.entries = store.entries.map((entry) => {
    if (entry.id !== id) return entry;
    changed = true;
    return {
      ...entry,
      status: patch.status,
      requestTotalMs: patch.requestTotalMs ?? entry.requestTotalMs,
      prismaQueryCount: patch.prismaQueryCount ?? entry.prismaQueryCount,
      dbTotalMs: patch.dbTotalMs ?? entry.dbTotalMs,
      dbWallMs: patch.dbWallMs ?? entry.dbWallMs,
      queries: patch.queries ?? entry.queries,
      setup: patch.setup ?? entry.setup,
      serverPhases: patch.serverPhases ?? entry.serverPhases,
      errorMessage: patch.errorMessage,
      completedAt: Date.now(),
    };
  });
  if (changed) emit();
};

/** Clear all captured entries. */
export const clearQueryStats = (): void => {
  readStore().entries = [];
  emit();
};

/** Subscribe to changes; returns an unsubscribe fn (for `useSyncExternalStore`). */
export const subscribeQueryStats = (listener: () => void): (() => void) => {
  const { listeners } = readStore();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Current snapshot (stable reference between changes). */
export const getQueryStatsSnapshot = (): QueryStatsEntry[] =>
  readStore().entries;
