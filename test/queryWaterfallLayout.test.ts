import { describe, expect, test } from "bun:test";

import { computeWaterfallLayout } from "../src/ui/queryWaterfallLayout";
import type { QueryStatRecord } from "../src/apollo/queryStatsStore";

const q = (
  overrides: Partial<QueryStatRecord> & { durationMs: number }
): QueryStatRecord => ({
  model: "Employee",
  action: "findMany",
  ...overrides,
});

describe("computeWaterfallLayout", () => {
  test("returns an empty layout for no queries", () => {
    const layout = computeWaterfallLayout([]);
    expect(layout.bars).toEqual([]);
    expect(layout.spanMs).toBe(1);
    expect(layout.hasRealOffsets).toBe(false);
  });

  test("places bars at real start offsets when present (concurrency visible)", () => {
    const layout = computeWaterfallLayout([
      q({ startOffsetMs: 0, durationMs: 100 }),
      q({ startOffsetMs: 10, durationMs: 80 }), // overlaps the first
      q({ startOffsetMs: 100, durationMs: 100 }), // starts after the first ends
    ]);

    expect(layout.hasRealOffsets).toBe(true);
    expect(layout.spanMs).toBe(200); // last query ends at 100 + 100
    expect(layout.bars[0].left).toBeCloseTo(0);
    expect(layout.bars[0].width).toBeCloseTo(0.5);
    // Second bar starts partway in and overlaps the first → left > 0.
    expect(layout.bars[1].left).toBeCloseTo(0.05);
    expect(layout.bars[2].left).toBeCloseTo(0.5);
  });

  test("falls back to a sequential layout when offsets are missing", () => {
    const layout = computeWaterfallLayout([
      q({ durationMs: 100 }),
      q({ durationMs: 100 }),
    ]);

    expect(layout.hasRealOffsets).toBe(false);
    expect(layout.spanMs).toBe(200);
    // Laid end-to-end: first at 0, second starts where the first ended.
    expect(layout.bars[0].left).toBeCloseTo(0);
    expect(layout.bars[1].left).toBeCloseTo(0.5);
    expect(layout.bars[0].startMs).toBe(0);
    expect(layout.bars[1].startMs).toBe(100);
  });

  test("gives zero-duration queries a visible minimum width", () => {
    const layout = computeWaterfallLayout([
      q({ startOffsetMs: 0, durationMs: 0 }),
      q({ startOffsetMs: 0, durationMs: 500 }),
    ]);
    expect(layout.bars[0].width).toBeGreaterThan(0);
  });

  test("keeps a zero-duration tail query visible at the right edge", () => {
    // The second query starts exactly at the span end with 0ms duration; it
    // must still render a visible sliver rather than a zero-width bar.
    const layout = computeWaterfallLayout([
      q({ startOffsetMs: 0, durationMs: 500 }),
      q({ startOffsetMs: 500, durationMs: 0 }),
    ]);
    expect(layout.spanMs).toBe(500);
    expect(layout.bars[1].width).toBeGreaterThan(0);
    expect(layout.bars[1].left + layout.bars[1].width).toBeLessThanOrEqual(
      1.0000001
    );
  });

  test("never lets a bar overflow the right edge", () => {
    const layout = computeWaterfallLayout([
      q({ startOffsetMs: 0, durationMs: 1000 }),
    ]);
    const bar = layout.bars[0];
    expect(bar.left + bar.width).toBeLessThanOrEqual(1.0000001);
  });
});
