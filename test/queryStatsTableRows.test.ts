import { describe, expect, test } from "bun:test";

import {
  countBySeverity,
  countByStatus,
  countByType,
  type QueryStatsTableQuery,
  selectQueryStatsRows,
  toQueryStatsTableRows,
} from "../src/ui/queryStatsTableRows";
import { SortOrder } from "../src/util/format";
import type { QueryStatsEntry } from "../src/apollo/queryStatsStore";

let nextId = 1;
const entry = (overrides: Partial<QueryStatsEntry>): QueryStatsEntry => ({
  id: nextId++,
  operationName: "GetThing",
  operationType: "QUERY",
  status: "success",
  requestTotalMs: 100,
  prismaQueryCount: 3,
  dbTotalMs: 50,
  dbWallMs: 50,
  queries: [],
  variables: {},
  at: 1000,
  ...overrides,
});

const baseQuery: QueryStatsTableQuery = {
  search: "",
  types: [],
  severities: [],
  statuses: [],
  sortField: "at",
  sortOrder: SortOrder.Desc,
};

describe("toQueryStatsTableRows", () => {
  test("derives a string id and severity per row", () => {
    const [row] = toQueryStatsTableRows([
      entry({ id: 7, prismaQueryCount: 50, dbTotalMs: 2000 }),
    ]);
    expect(row.id).toBe("7");
    expect(row.severity).toBe("high");
  });

  test("ranks concurrent work by wall time instead of the inflated sum", () => {
    const [row] = toQueryStatsTableRows([
      entry({ prismaQueryCount: 5, dbTotalMs: 2000, dbWallMs: 100 }),
    ]);

    expect(row.dbWallMs).toBe(100);
    expect(row.severity).toBe("ok");
  });
});

describe("selectQueryStatsRows", () => {
  const rows = toQueryStatsTableRows([
    entry({
      operationName: "ListEmployees",
      operationType: "QUERY",
      dbTotalMs: 500,
      dbWallMs: 50,
      at: 3,
    }),
    entry({
      operationName: "CreateEmployee",
      operationType: "MUTATION",
      dbTotalMs: 800,
      dbWallMs: 400,
      at: 2,
    }),
    entry({
      operationName: "ListLicenses",
      operationType: "QUERY",
      dbTotalMs: 6000,
      dbWallMs: 1500,
      at: 1,
    }),
  ]);

  test("search matches operation name and type case-insensitively", () => {
    const result = selectQueryStatsRows(rows, { ...baseQuery, search: "list" });
    expect(result.map((r) => r.operationName)).toEqual([
      "ListEmployees",
      "ListLicenses",
    ]);
  });

  test("filters by operation type facet", () => {
    const result = selectQueryStatsRows(rows, {
      ...baseQuery,
      types: ["MUTATION"],
    });
    expect(result).toHaveLength(1);
    expect(result[0].operationName).toBe("CreateEmployee");
  });

  test("filters by severity facet", () => {
    const result = selectQueryStatsRows(rows, {
      ...baseQuery,
      severities: ["high"],
    });
    expect(result.map((r) => r.operationName)).toEqual(["ListLicenses"]);
  });

  test("filters by status facet", () => {
    const mixed = toQueryStatsTableRows([
      entry({ operationName: "OkOp", status: "success", at: 3 }),
      entry({ operationName: "PendingOp", status: "pending", at: 2 }),
      entry({
        operationName: "FailedOp",
        status: "error",
        errorMessage: "Not authorized",
        at: 1,
      }),
    ]);
    const result = selectQueryStatsRows(mixed, {
      ...baseQuery,
      statuses: ["error", "pending"],
    });
    expect(result.map((r) => r.operationName)).toEqual([
      "PendingOp",
      "FailedOp",
    ]);
  });

  test("search matches a failed row's error message", () => {
    const withError = toQueryStatsTableRows([
      entry({
        operationName: "FailedOp",
        status: "error",
        errorMessage: "boom",
      }),
      entry({ operationName: "OkOp", status: "success" }),
    ]);
    const result = selectQueryStatsRows(withError, {
      ...baseQuery,
      search: "boom",
    });
    expect(result.map((r) => r.operationName)).toEqual(["FailedOp"]);
  });

  test("sorts by dbWallMs ascending and descending", () => {
    const asc = selectQueryStatsRows(rows, {
      ...baseQuery,
      sortField: "dbWallMs",
      sortOrder: SortOrder.Asc,
    });
    expect(asc.map((r) => r.dbWallMs)).toEqual([50, 400, 1500]);

    const desc = selectQueryStatsRows(rows, {
      ...baseQuery,
      sortField: "dbWallMs",
      sortOrder: SortOrder.Desc,
    });
    expect(desc.map((r) => r.dbWallMs)).toEqual([1500, 400, 50]);
  });

  test("sorts by operation name alphabetically", () => {
    const asc = selectQueryStatsRows(rows, {
      ...baseQuery,
      sortField: "operationName",
      sortOrder: SortOrder.Asc,
    });
    expect(asc.map((r) => r.operationName)).toEqual([
      "CreateEmployee",
      "ListEmployees",
      "ListLicenses",
    ]);
  });

  test("does not mutate the input rows array", () => {
    const snapshot = rows.map((r) => r.operationName);
    selectQueryStatsRows(rows, {
      ...baseQuery,
      sortField: "operationName",
      sortOrder: SortOrder.Asc,
    });
    expect(rows.map((r) => r.operationName)).toEqual(snapshot);
  });
});

describe("facet counts", () => {
  const rows = toQueryStatsTableRows([
    entry({ operationType: "QUERY", dbWallMs: 50 }),
    entry({ operationType: "QUERY", dbWallMs: 1500 }),
    entry({ operationType: "MUTATION", dbWallMs: 400 }),
  ]);

  test("countByType tallies per operation type", () => {
    const counts = countByType(rows);
    expect(counts.get("QUERY")).toBe(2);
    expect(counts.get("MUTATION")).toBe(1);
  });

  test("countBySeverity tallies per severity", () => {
    const counts = countBySeverity(rows);
    expect(counts.ok).toBe(1);
    expect(counts.warn).toBe(1);
    expect(counts.high).toBe(1);
  });

  test("countByStatus tallies per lifecycle status", () => {
    const statusRows = toQueryStatsTableRows([
      entry({ status: "success" }),
      entry({ status: "success" }),
      entry({ status: "pending" }),
      entry({ status: "error" }),
    ]);
    const counts = countByStatus(statusRows);
    expect(counts.success).toBe(2);
    expect(counts.pending).toBe(1);
    expect(counts.error).toBe(1);
  });
});

describe("setup column", () => {
  test("prefers the operation's own build time over the batch mark", () => {
    const [row] = toQueryStatsTableRows([
      entry({
        setup: {
          contextBuildMs: 210,
          steps: {},
          queryCount: 4,
          dbTotalMs: 20,
          dbWallMs: 18,
          queries: [],
        },
        serverPhases: {
          isFirstRequestOnInstance: false,
          handlerToExecuteMs: 120,
          schemaModuleEvalMs: null,
          toSchemaMs: null,
          createContextMs: 95,
          contextToExecuteMs: 1,
        },
      }),
    ]);
    expect(row?.setupMs).toBe(210);
    expect(row?.setupQueryCount).toBe(4);
  });

  test("shows zero setup for an older server", () => {
    const [row] = toQueryStatsTableRows([entry({})]);
    expect(row?.setupMs).toBe(0);
    expect(row?.setupQueryCount).toBe(0);
  });
});
