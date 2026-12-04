import { SortOrder } from "../util/format";
import type {
  QueryStatsEntry,
  QueryStatus,
} from "../apollo/queryStatsStore";
import { operationSeverity, type Severity } from "./queryStatsSeverity";

/**
 * View-model + pure filter/sort/search logic backing the debug-bar query-stats
 * DataTable. Kept framework-free so the (client-side) filtering is unit
 * testable without rendering the table.
 */

/** Sortable/filterable row derived from a captured operation. */
export interface QueryStatsTableRow {
  /** Stable string id for DataTable row identity + expansion. */
  id: string;
  /** The underlying captured entry (used by the expanded waterfall + prompts). */
  entry: QueryStatsEntry;
  operationType: string;
  operationName: string;
  /** Request lifecycle status (pending / success / error). */
  status: QueryStatus;
  prismaQueryCount: number;
  dbWallMs: number;
  requestTotalMs: number;
  /**
   * server time building this operation's context (who you are,
   * view-as, site reach) before its first resolver; 0 when not reported.
   */
  setupMs: number;
  /** Prisma queries that setup ran (not in `prismaQueryCount`). */
  setupQueryCount: number;
  /** Client capture time (ms since epoch). */
  at: number;
  severity: Severity;
}

export type QueryStatsSortField =
  | "operationType"
  | "operationName"
  | "prismaQueryCount"
  | "dbWallMs"
  | "requestTotalMs"
  | "setupMs"
  | "at";

export interface QueryStatsTableQuery {
  search: string;
  /** Selected operation types (empty = all). */
  types: string[];
  /** Selected severities (empty = all). */
  severities: string[];
  /** Selected lifecycle statuses (empty = all). */
  statuses: string[];
  sortField: QueryStatsSortField;
  sortOrder: SortOrder;
}

/** Map captured entries (newest first) to table rows. */
export const toQueryStatsTableRows = (
  entries: QueryStatsEntry[]
): QueryStatsTableRow[] =>
  entries.map((entry) => ({
    id: String(entry.id),
    entry,
    operationType: entry.operationType,
    operationName: entry.operationName,
    status: entry.status,
    prismaQueryCount: entry.prismaQueryCount,
    dbWallMs: entry.dbWallMs,
    requestTotalMs: entry.requestTotalMs,
    // per-operation build time; the cold-start createContextMs is
    // shared by every operation in a batched request.
    setupMs:
      entry.setup?.contextBuildMs ?? entry.serverPhases?.createContextMs ?? 0,
    setupQueryCount: entry.setup?.queryCount ?? 0,
    at: entry.at,
    severity: operationSeverity(entry.prismaQueryCount, entry.dbWallMs),
  }));

const matchesSearch = (row: QueryStatsTableRow, needle: string): boolean => {
  if (needle.length === 0) return true;
  const haystack =
    `${row.operationType} ${row.operationName} ${row.entry.errorMessage ?? ""}`.toLowerCase();
  return haystack.includes(needle);
};

const compareField = (
  a: QueryStatsTableRow,
  b: QueryStatsTableRow,
  field: QueryStatsSortField
): number => {
  if (field === "operationName" || field === "operationType") {
    return a[field].localeCompare(b[field]);
  }
  return a[field] - b[field];
};

/**
 * Apply the active search, facet filters, and sort to the rows. Filtering is
 * intentionally client-side: the store holds at most ~50 entries.
 */
export const selectQueryStatsRows = (
  rows: QueryStatsTableRow[],
  query: QueryStatsTableQuery
): QueryStatsTableRow[] => {
  const needle = query.search.trim().toLowerCase();
  const typeSet = new Set(query.types);
  const severitySet = new Set(query.severities);
  const statusSet = new Set(query.statuses);

  const filtered = rows.filter(
    (row) =>
      matchesSearch(row, needle) &&
      (typeSet.size === 0 || typeSet.has(row.operationType)) &&
      (severitySet.size === 0 || severitySet.has(row.severity)) &&
      (statusSet.size === 0 || statusSet.has(row.status))
  );

  const direction = query.sortOrder === SortOrder.Asc ? 1 : -1;
  return [...filtered].sort((a, b) => {
    const primary = compareField(a, b, query.sortField) * direction;
    // Stable tie-break by capture time (newest first) so equal metrics keep a
    // predictable order regardless of the active sort column.
    return primary !== 0 ? primary : b.at - a.at;
  });
};

/** Count rows per operation type (for facet option badges). */
export const countByType = (
  rows: QueryStatsTableRow[]
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.operationType, (counts.get(row.operationType) ?? 0) + 1);
  }
  return counts;
};

/** Count rows per severity (for facet option badges). */
export const countBySeverity = (
  rows: QueryStatsTableRow[]
): Record<Severity, number> => {
  const counts: Record<Severity, number> = { ok: 0, warn: 0, high: 0 };
  for (const row of rows) counts[row.severity] += 1;
  return counts;
};

/** Count rows per lifecycle status (for facet option badges). */
export const countByStatus = (
  rows: QueryStatsTableRow[]
): Record<QueryStatus, number> => {
  const counts: Record<QueryStatus, number> = {
    pending: 0,
    success: 0,
    error: 0,
  };
  for (const row of rows) counts[row.status] += 1;
  return counts;
};
