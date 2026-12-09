import { describe, expect, test } from "bun:test";

import {
  beginQueryStats,
  clearQueryStats,
  getQueryStatsSnapshot,
} from "../src/apollo/queryStatsStore";

describe("query stats store", () => {
  test("two copies of the module share one store", async () => {
    // A query string makes Bun load a second, separate copy of the module,
    // the same as the ./apollo and ./panel bundles each carrying their own.
    const secondCopy = "../src/apollo/queryStatsStore.ts?second-copy";
    const copy = (await import(
      secondCopy
    )) as typeof import("../src/apollo/queryStatsStore");
    clearQueryStats();
    beginQueryStats({
      operationName: "Viewer",
      operationType: "query",
      variables: {},
    });
    expect(copy.getQueryStatsSnapshot()).toHaveLength(1);
    expect(copy.getQueryStatsSnapshot()).toBe(getQueryStatsSnapshot());
    copy.clearQueryStats();
    expect(getQueryStatsSnapshot()).toHaveLength(0);
  });
});
