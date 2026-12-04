import type { QueryStatRecord } from "../apollo/queryStatsStore";

/**
 * Layout math for the per-operation query waterfall. Kept as a pure module so
 * the placement logic (real start offsets vs. a sequential fallback) is unit
 * testable independently of React.
 */

/** A single positioned bar, with left/width as fractions of the timeline. */
export interface WaterfallBar {
  /** Start offset from the operation's request start, in ms. */
  startMs: number;
  /** Query duration in ms. */
  durationMs: number;
  /** Left edge as a fraction of the total span (0..1). */
  left: number;
  /** Width as a fraction of the total span (0..1), never zero. */
  width: number;
}

export interface WaterfallLayout {
  bars: WaterfallBar[];
  /** Total timeline span in ms (end of the last query, at least 1). */
  spanMs: number;
  /**
   * True when every query carried a real start offset, so the bars reflect
   * actual concurrency. False when we synthesized a sequential layout because
   * the server payload lacked offsets (older responses).
   */
  hasRealOffsets: boolean;
}

/** Minimum visible width so zero/sub-ms queries still render a sliver. */
const MIN_WIDTH_FRACTION = 0.004;

const hasFiniteOffsets = (queries: QueryStatRecord[]): boolean =>
  queries.every(
    (query) =>
      typeof query.startOffsetMs === "number" &&
      Number.isFinite(query.startOffsetMs)
  );

/**
 * Compute waterfall bar positions from a query list.
 *
 * When every query has a `startOffsetMs`, bars are placed at their true start
 * on a shared timeline (concurrent queries overlap). Otherwise the offsets are
 * synthesized by laying queries end-to-end in completion order, so the view
 * degrades to a readable sequential waterfall rather than every bar stacking at
 * the left edge.
 */
export const computeWaterfallLayout = (
  queries: QueryStatRecord[]
): WaterfallLayout => {
  if (queries.length === 0) {
    return { bars: [], spanMs: 1, hasRealOffsets: false };
  }

  const hasRealOffsets = hasFiniteOffsets(queries);

  let cursor = 0;
  const starts = queries.map((query) => {
    if (hasRealOffsets) {
      return Math.max(0, query.startOffsetMs ?? 0);
    }
    const start = cursor;
    cursor += Math.max(0, query.durationMs);
    return start;
  });

  const spanMs = Math.max(
    1,
    ...queries.map(
      (query, index) => starts[index] + Math.max(0, query.durationMs)
    )
  );

  const bars: WaterfallBar[] = queries.map((query, index) => {
    const startMs = starts[index];
    const durationMs = Math.max(0, query.durationMs);
    // Clamp `left` so there is always room for at least MIN_WIDTH_FRACTION: a
    // zero/sub-ms query that starts at the very end of the span would otherwise
    // get left=1 → width=0 and vanish, underreporting end-of-request fan-out.
    const left = Math.min(1 - MIN_WIDTH_FRACTION, startMs / spanMs);
    const rawWidth = durationMs / spanMs;
    const width = Math.min(1 - left, Math.max(rawWidth, MIN_WIDTH_FRACTION));
    return { startMs, durationMs, left, width };
  });

  return { bars, spanMs, hasRealOffsets };
};
