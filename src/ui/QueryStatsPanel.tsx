"use client";

import { useSyncExternalStore } from "react";
import {
  clearQueryStats,
  getQueryStatsSnapshot,
  type QueryStatsEntry,
  subscribeQueryStats,
} from "../apollo/queryStatsStore";
import { QueryStatsTable } from "./QueryStatsTable";
import { QueryStatsTimeline } from "./QueryStatsTimeline";
import { useNow } from "./useNow";

const EMPTY: QueryStatsEntry[] = [];

export interface QueryStatsPanelProps {
  /** Heading above the panel. Pass `null` to hide it. */
  title?: string | null;
  /** Hide the "Debug with AI" buttons. */
  hideDebugWithAi?: boolean;
  /** Hide the DB load timeline chart (and skip loading Recharts). */
  hideTimeline?: boolean;
  /** Called after a prompt is copied, e.g. to show a toast. */
  onPromptCopied?: (prompt: string) => void;
}

/**
 * Ready-made DB Queries panel: a live feed of the GraphQL operations captured
 * by `createQueryStatsLink`, with a DB load timeline, a searchable table and a
 * per-query waterfall. Drop it into any dev toolbar or page.
 */
export const QueryStatsPanel = ({
  title = "GraphQL DB queries",
  hideDebugWithAi = false,
  hideTimeline = false,
  onPromptCopied,
}: QueryStatsPanelProps) => {
  const entries = useSyncExternalStore(subscribeQueryStats, getQueryStatsSnapshot, () => EMPTY);
  const now = useNow();
  const completed = entries.filter((entry) => entry.status === "success");

  return (
    <div className="space-y-4" data-testid="query-stats-panel">
      <div className="flex items-center justify-between gap-3">
        {title !== null && <h3 className="text-base font-semibold">{title}</h3>}
        <button
          type="button"
          onClick={clearQueryStats}
          disabled={entries.length === 0}
          className="rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
        >
          Clear
        </button>
      </div>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No operations captured yet. Use the app to trigger GraphQL requests and they will appear here.
        </p>
      ) : (
        <>
          {!hideTimeline && <QueryStatsTimeline entries={completed} />}
          <QueryStatsTable
            entries={entries}
            now={now}
            hideDebugWithAi={hideDebugWithAi}
            onPromptCopied={onPromptCopied}
          />
        </>
      )}
    </div>
  );
};
