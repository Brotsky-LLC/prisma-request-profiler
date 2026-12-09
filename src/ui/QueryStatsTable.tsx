"use client";

import { Fragment, type ReactNode, useMemo, useState } from "react";
import type { QueryStatsEntry, QueryStatus } from "../apollo/queryStatsStore";
import { cn, formatCount, formatMillis, SortOrder } from "../util/format";
import { buildOperationDebugPrompt, buildQueryDebugPrompt } from "./buildDebugPrompt";
import { DebugWithAiButton } from "./DebugWithAiButton";
import { formatAgo } from "./formatAgo";
import { MetricPill } from "./MetricPill";
import { QueryWaterfall } from "./QueryWaterfall";
import { dbMsSeverity, queryCountSeverity, type Severity, severityTone } from "./queryStatsSeverity";
import { STATUS_LABEL, STATUS_ORDER } from "./queryStatsStatus";
import {
  type QueryStatsSortField,
  type QueryStatsTableRow,
  selectQueryStatsRows,
  toQueryStatsTableRows,
} from "./queryStatsTableRows";

export interface QueryStatsTableProps {
  entries: QueryStatsEntry[];
  /** Shared live timestamp so the "ago" column stays fresh (see `useNow`). */
  now: number;
  /** Hide the "Debug with AI" buttons. */
  hideDebugWithAi?: boolean;
  /** Called after a prompt is copied, e.g. to show a toast. */
  onPromptCopied?: (prompt: string) => void;
}

const SEVERITY_FILTERS: Array<{ value: Severity; label: string }> = [
  { value: "high", label: "High" },
  { value: "warn", label: "Warning" },
  { value: "ok", label: "Healthy" },
];

const STATUS_CLASS: Record<QueryStatus, string> = {
  pending: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  success: "border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300",
  error: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300",
};

const NoMetric = () => <span className="text-muted-foreground">—</span>;

const toggle = (values: string[], value: string): string[] =>
  values.includes(value) ? values.filter((v) => v !== value) : [...values, value];

const FilterChip = ({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={cn(
      "rounded-full border px-2.5 py-0.5 text-xs",
      active ? "border-foreground bg-foreground text-background" : "hover:bg-muted"
    )}
  >
    {children}
  </button>
);

const COLUMNS: Array<{ field: QueryStatsSortField; label: string; numeric?: boolean }> = [
  { field: "operationType", label: "Type" },
  { field: "operationName", label: "Operation" },
  { field: "prismaQueryCount", label: "Queries", numeric: true },
  { field: "dbWallMs", label: "DB Wall", numeric: true },
  { field: "requestTotalMs", label: "Request", numeric: true },
  { field: "setupMs", label: "Setup", numeric: true },
  { field: "at", label: "When", numeric: true },
];

const isExpandable = (row: QueryStatsTableRow): boolean =>
  row.entry.queries.length > 0 ||
  row.entry.status === "error" ||
  row.entry.setup !== undefined ||
  row.entry.serverPhases !== undefined;

/**
 * Searchable, filterable, sortable table of captured GraphQL operations. Each
 * row expands to its per-query waterfall. All state is client-side; the store
 * holds at most about 50 entries. Plain markup with Tailwind classes on
 * shadcn-style tokens, no table library required.
 */
export const QueryStatsTable = ({
  entries,
  now,
  hideDebugWithAi = false,
  onPromptCopied,
}: QueryStatsTableProps) => {
  const [search, setSearch] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [severities, setSeverities] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [sortField, setSortField] = useState<QueryStatsSortField>("at");
  const [sortOrder, setSortOrder] = useState<SortOrder>(SortOrder.Desc);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const allRows = useMemo(() => toQueryStatsTableRows(entries), [entries]);
  const rows = useMemo(
    () =>
      selectQueryStatsRows(allRows, { search, types, severities, statuses, sortField, sortOrder }),
    [allRows, search, types, severities, statuses, sortField, sortOrder]
  );
  const typeOptions = useMemo(
    () => [...new Set(allRows.map((row) => row.operationType))].sort(),
    [allRows]
  );
  const isFiltered =
    search.trim().length > 0 || types.length > 0 || severities.length > 0 || statuses.length > 0;

  const sortBy = (field: QueryStatsSortField) => {
    if (field === sortField) {
      setSortOrder(sortOrder === SortOrder.Asc ? SortOrder.Desc : SortOrder.Asc);
    } else {
      setSortField(field);
      setSortOrder(field === "operationName" || field === "operationType" ? SortOrder.Asc : SortOrder.Desc);
    }
  };

  const toggleRow = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const hasMetrics = (row: QueryStatsTableRow) => row.status === "success";
  const columnCount = COLUMNS.length + 2 + (hideDebugWithAi ? 0 : 1);

  return (
    <div className="space-y-3" data-testid="query-stats-table">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search operations…"
          aria-label="Search captured GraphQL operations"
          className="h-8 w-56 rounded-md border bg-background px-2 text-sm"
        />
        {STATUS_ORDER.map((status) => (
          <FilterChip
            key={status}
            active={statuses.includes(status)}
            onClick={() => setStatuses(toggle(statuses, status))}
          >
            {STATUS_LABEL[status]}
          </FilterChip>
        ))}
        <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
        {SEVERITY_FILTERS.map(({ value, label }) => (
          <FilterChip
            key={value}
            active={severities.includes(value)}
            onClick={() => setSeverities(toggle(severities, value))}
          >
            {label}
          </FilterChip>
        ))}
        {typeOptions.length > 1 && <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />}
        {typeOptions.length > 1 &&
          typeOptions.map((type) => (
            <FilterChip key={type} active={types.includes(type)} onClick={() => setTypes(toggle(types, type))}>
              {type}
            </FilterChip>
          ))}
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="w-8 px-2 py-2">
                <span className="sr-only">Expand</span>
              </th>
              {COLUMNS.slice(0, 2).map((column) => (
                <SortHeader key={column.field} column={column} sortField={sortField} sortOrder={sortOrder} onSort={sortBy} />
              ))}
              <th className="px-2 py-2 font-medium">Status</th>
              {COLUMNS.slice(2).map((column) => (
                <SortHeader key={column.field} column={column} sortField={sortField} sortOrder={sortOrder} onSort={sortBy} />
              ))}
              {!hideDebugWithAi && (
                <th className="px-2 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={columnCount} className="px-3 py-6 text-center text-muted-foreground">
                  {isFiltered ? "No operations match the current filters." : "No operations captured yet."}
                </td>
              </tr>
            )}
            {rows.map((row) => {
              const open = expanded.has(row.id);
              const expandable = isExpandable(row);
              return (
                <Fragment key={row.id}>
                  <tr className="border-t align-middle" data-testid="query-stats-row">
                    <td className="px-2 py-1.5">
                      {expandable && (
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-label={`${open ? "Collapse" : "Expand"} query breakdown for ${row.operationName}`}
                          onClick={() => toggleRow(row.id)}
                          className="h-6 w-6 rounded hover:bg-muted"
                        >
                          {open ? "▾" : "▸"}
                        </button>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-xs text-muted-foreground uppercase">{row.operationType}</td>
                    <td className="max-w-[18rem] truncate px-2 py-1.5 font-medium">{row.operationName}</td>
                    <td className="px-2 py-1.5">
                      <span
                        data-testid="query-stats-status-badge"
                        title={row.status === "error" ? row.entry.errorMessage : undefined}
                        className={cn("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium", STATUS_CLASS[row.status])}
                      >
                        {STATUS_LABEL[row.status]}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      {hasMetrics(row) ? (
                        <MetricPill
                          label={`${formatCount(row.prismaQueryCount)} q`}
                          explanation="Prisma query count: how many database operations this GraphQL operation issued. High counts usually mean an N+1 pattern."
                          tone={severityTone[queryCountSeverity(row.prismaQueryCount)]}
                        />
                      ) : (
                        <NoMetric />
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      {hasMetrics(row) ? (
                        <MetricPill
                          label={`${formatMillis(row.dbWallMs)} db`}
                          explanation="DB wall time: request time covered by one or more Prisma queries. Concurrent queries count once."
                          tone={severityTone[dbMsSeverity(row.dbWallMs)]}
                        />
                      ) : (
                        <NoMetric />
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      {hasMetrics(row) ? (
                        <MetricPill
                          label={`${formatMillis(row.requestTotalMs)} req`}
                          explanation="Total request time: end-to-end server time for the operation, including work beyond the database."
                        />
                      ) : (
                        <NoMetric />
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      {hasMetrics(row) && row.entry.serverPhases ? (
                        <MetricPill
                          label={`${formatMillis(row.setupMs)} · ${formatCount(row.setupQueryCount)} q`}
                          explanation="Request setup: server time before the first resolver (building the context) and the Prisma queries it ran. Expand the row for each step."
                        />
                      ) : (
                        <NoMetric />
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-[11px] text-muted-foreground tabular-nums">
                      <span title={new Date(row.at).toISOString()}>{formatAgo(row.at, now)}</span>
                    </td>
                    {!hideDebugWithAi && (
                      <td className="px-2 py-1.5 text-right">
                        <DebugWithAiButton
                          title={`${row.operationType} ${row.operationName}`}
                          buildPrompt={(request) => buildOperationDebugPrompt({ entry: row.entry, request })}
                          onCopied={onPromptCopied}
                        />
                      </td>
                    )}
                  </tr>
                  {open && (
                    <tr className="border-t bg-muted/20">
                      <td colSpan={columnCount}>
                        <QueryWaterfall
                          entry={row.entry}
                          renderQueryAction={
                            hideDebugWithAi
                              ? undefined
                              : (query, position) => (
                                  <DebugWithAiButton
                                    compact
                                    title={`Query #${position}`}
                                    buildPrompt={(request) =>
                                      buildQueryDebugPrompt({ entry: row.entry, query, position, request })
                                    }
                                    onCopied={onPromptCopied}
                                  />
                                )
                          }
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

const SortHeader = ({
  column,
  sortField,
  sortOrder,
  onSort,
}: {
  column: { field: QueryStatsSortField; label: string };
  sortField: QueryStatsSortField;
  sortOrder: SortOrder;
  onSort: (field: QueryStatsSortField) => void;
}) => {
  const active = column.field === sortField;
  return (
    <th
      className="px-2 py-2 font-medium"
      aria-sort={active ? (sortOrder === SortOrder.Asc ? "ascending" : "descending") : "none"}
    >
      <button type="button" onClick={() => onSort(column.field)} className="inline-flex items-center gap-1 hover:text-foreground">
        {column.label}
        <span aria-hidden="true" className={cn(!active && "opacity-0")}>
          {sortOrder === SortOrder.Asc ? "↑" : "↓"}
        </span>
      </button>
    </th>
  );
};
