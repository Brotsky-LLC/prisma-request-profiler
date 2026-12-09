import { createElement, type ReactNode } from "react";
import { QueryStatsPanel, type QueryStatsPanelProps } from "../ui/QueryStatsPanel";

/**
 * A debug toolbar panel description. Structurally compatible with
 * `@brotskyllc/debug-bar`'s `DebugBarPanel`, so no dependency between the two
 * packages is needed.
 */
export interface QueryStatsPanelDefinition {
  id: string;
  title: string;
  render: () => ReactNode;
}

export interface QueryStatsPanelOptions extends QueryStatsPanelProps {
  /** Panel id. Defaults to `"db-queries"`. */
  id?: string;
  /** Tab label. Defaults to `"DB Queries"`. */
  tabTitle?: string;
}

/** The DB Queries panel, ready to register with a debug toolbar. */
export const queryStatsPanel = ({
  id = "db-queries",
  tabTitle = "DB Queries",
  ...props
}: QueryStatsPanelOptions = {}): QueryStatsPanelDefinition => ({
  id,
  title: tabTitle,
  render: () => createElement(QueryStatsPanel, props),
});
