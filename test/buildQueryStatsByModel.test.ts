import { describe, expect, test } from "bun:test";

import { buildQueryStatsByModel } from "../src/yoga/buildQueryStatsByModel";

const queries = [
  { model: "Tag", action: "findMany", startOffsetMs: 0, durationMs: 4 },
  {
    model: null,
    action: "$queryRaw",
    label: "SELECT License",
    startOffsetMs: 0,
    durationMs: 10,
  },
  {
    model: null,
    action: "$executeRaw",
    label: "SELECT set_config",
    startOffsetMs: 0,
    durationMs: 1,
  },
];

describe("buildQueryStatsByModel", () => {
  test("the debug payload splits raw SQL by label", () => {
    expect(buildQueryStatsByModel(queries, { splitRawByLabel: true })).toEqual({
      Tag: { count: 1, totalMs: 4 },
      "$raw (SELECT License)": { count: 1, totalMs: 10 },
      "$raw (SELECT set_config)": { count: 1, totalMs: 1 },
    });
  });

  test("the log line keeps one $raw key", () => {
    expect(buildQueryStatsByModel(queries, { splitRawByLabel: false })).toEqual(
      {
        Tag: { count: 1, totalMs: 4 },
        $raw: { count: 2, totalMs: 11 },
      }
    );
  });
});
