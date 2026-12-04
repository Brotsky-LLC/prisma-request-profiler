/**
 * Presentation metadata for a captured GraphQL operation's lifecycle status
 * (`pending` / `success` / `error`) in the debug-bar "DB Queries" tab. Kept
 * separate from performance `severity` (queryStatsSeverity.ts): status is about
 * whether the request is in flight or failed, severity about how heavy it was.
 */

import type { QueryStatus } from "../apollo/queryStatsStore";

/** Facet/column ordering: surface failures first, then in-flight, then done. */
export const STATUS_ORDER: QueryStatus[] = ["error", "pending", "success"];

/** Short label shown on the status pill and in the status facet. */
export const STATUS_LABEL: Record<QueryStatus, string> = {
  pending: "Pending",
  success: "Success",
  error: "Failed",
};

/**
 * Shared `Badge` variant per status: the status cell reuses the
 * app's badge instead of hand-rolling pill geometry and colours.
 */
export const statusBadgeVariant: Record<
  QueryStatus,
  "info-static" | "success-static" | "destructive-static"
> = {
  pending: "info-static",
  success: "success-static",
  error: "destructive-static",
};

/**
 * Concrete hex fills per status for contexts that can't use utility classes
 * (e.g. the facet option color dot). Pending uses brand Royal Blue.
 */
export const statusHexColor: Record<QueryStatus, string> = {
  pending: "#3078C0",
  success: "#22c55e",
  error: "#ef4444",
};
