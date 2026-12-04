"use client";

import type { ReactNode } from "react";
import type { QueryStatRecord, QueryStatsEntry } from "../apollo/queryStatsStore";
import { queryRecordName } from "../core/queryRecordName";
import { cn } from "../util/format";
import { formatMillis } from "../util/format";
import { queryMsSeverity, severityBarClass } from "./queryStatsSeverity";
import { computeWaterfallLayout } from "./queryWaterfallLayout";
import { RequestSetupBreakdown } from "./RequestSetupBreakdown";

interface QueryWaterfallProps {
  entry: QueryStatsEntry;
  /**
   * Optional control at the end of each query row, for example a button that
   * copies `buildQueryDebugPrompt(...)` for an AI assistant.
   */
  renderQueryAction?: (query: QueryStatRecord, position: number) => ReactNode;
}

/**
 * Per-operation query waterfall: one horizontal bar per Prisma query placed on
 * a shared timeline by its real start offset (see {@link computeWaterfallLayout}).
 * Queries issued concurrently (e.g. under `Promise.all`) overlap, so N+1 fan-out
 * and serial dependency chains are both visible. When the server payload lacks
 * offsets the layout degrades to a sequential end-to-end view.
 */
export const QueryWaterfall = ({
  entry,
  renderQueryAction,
}: QueryWaterfallProps) => {
  const { bars, spanMs, hasRealOffsets } = computeWaterfallLayout(
    entry.queries
  );

  return (
    <div className="space-y-3 p-4">
      {entry.status === "error" && (
        <div>
          <p className="mb-1 text-xs font-medium text-destructive-strong">
            Error
          </p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border border-red-500/30 bg-red-500/10 p-2 text-xs text-destructive-strong-tint">
            {entry.errorMessage ?? "Request failed."}
          </pre>
        </div>
      )}

      {Object.keys(entry.variables).length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            Variables
          </p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/50 p-2 text-xs">
            {JSON.stringify(entry.variables, null, 2)}
          </pre>
        </div>
      )}

      <RequestSetupBreakdown entry={entry} />

      <div className="space-y-1">
        <p className="text-xs font-medium text-muted-foreground">
          Operation queries
        </p>
        <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
          <span>0 ms</span>
          <span>
            {hasRealOffsets ? "start → duration" : "sequential (no start data)"}
          </span>
          <span>{formatMillis(spanMs)}</span>
        </div>

        {entry.queries.map((query, index) => {
          const bar = bars[index];
          const severity = queryMsSeverity(query.durationMs);
          return (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: a captured entry's query list is immutable and positional
              key={`${entry.id}-${index}`}
              className="flex items-center gap-2 text-xs"
            >
              <span className="w-8 shrink-0 text-right text-muted-foreground tabular-nums">
                {index + 1}
              </span>
              <span
                className="w-56 shrink-0 truncate font-medium"
                title={queryRecordName(query)}
              >
                {queryRecordName(query)}
              </span>
              <span className="relative h-3 min-w-0 flex-1 rounded-sm bg-muted/60">
                <span
                  className={cn(
                    "absolute inset-y-0 rounded-sm",
                    severityBarClass[severity]
                  )}
                  style={{
                    left: `${bar.left * 100}%`,
                    width: `${bar.width * 100}%`,
                  }}
                  title={`starts at ${formatMillis(bar.startMs)} · ${formatMillis(query.durationMs)}`}
                />
              </span>
              <span className="w-16 shrink-0 text-right tabular-nums">
                {formatMillis(query.durationMs)}
              </span>
              {renderQueryAction?.(query, index + 1)}
            </div>
          );
        })}
      </div>
    </div>
  );
};
