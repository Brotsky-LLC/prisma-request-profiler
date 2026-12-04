import { beforeEach, describe, expect, test } from "bun:test";

import {
  beginQueryStats,
  clearQueryStats,
  getQueryStatsSnapshot,
  resolveQueryStats,
  subscribeQueryStats,
} from "../src/apollo/queryStatsStore";

const begin = (operationName = "GetThing") =>
  beginQueryStats({
    operationName,
    operationType: "QUERY",
    variables: {},
  });

describe("queryStatsStore lifecycle", () => {
  beforeEach(() => {
    clearQueryStats();
  });

  test("beginQueryStats appends a pending entry newest-first", () => {
    begin("First");
    begin("Second");

    const snapshot = getQueryStatsSnapshot();
    expect(snapshot).toHaveLength(2);
    expect(snapshot[0].operationName).toBe("Second");
    expect(snapshot[0].status).toBe("pending");
    expect(snapshot[0].completedAt).toBeUndefined();
  });

  test("resolveQueryStats settles a pending entry to success with stats", () => {
    const id = begin();
    resolveQueryStats(id, {
      status: "success",
      requestTotalMs: 120,
      prismaQueryCount: 4,
      dbTotalMs: 80,
      dbWallMs: 60,
      queries: [{ model: "Org", action: "findMany", durationMs: 80 }],
    });

    const [entry] = getQueryStatsSnapshot();
    expect(entry.status).toBe("success");
    expect(entry.prismaQueryCount).toBe(4);
    expect(entry.dbTotalMs).toBe(80);
    expect(entry.dbWallMs).toBe(60);
    expect(entry.queries).toHaveLength(1);
    expect(entry.errorMessage).toBeUndefined();
    expect(entry.completedAt).toBeGreaterThan(0);
  });

  test("resolveQueryStats settles a pending entry to error with a message", () => {
    const id = begin();
    resolveQueryStats(id, {
      status: "error",
      errorMessage: "Not authorized",
    });

    const [entry] = getQueryStatsSnapshot();
    expect(entry.status).toBe("error");
    expect(entry.errorMessage).toBe("Not authorized");
    expect(entry.prismaQueryCount).toBe(0);
  });

  test("resolveQueryStats no-ops for an unknown/evicted id", () => {
    const id = begin();
    resolveQueryStats(id + 999, { status: "success" });

    const [entry] = getQueryStatsSnapshot();
    expect(entry.status).toBe("pending");
  });

  test("notifies subscribers on begin and resolve", () => {
    let notifications = 0;
    const unsubscribe = subscribeQueryStats(() => {
      notifications += 1;
    });

    const id = begin();
    resolveQueryStats(id, { status: "success" });
    unsubscribe();

    expect(notifications).toBe(2);
  });
});
