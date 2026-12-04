import { describe, expect, test } from "bun:test";
import { describeRawSql } from "../src/core/describeRawSql";
import { namedSql } from "../src/core/namedSql";
import { readRawSqlText } from "../src/core/readRawSqlText";

describe("namedSql", () => {
  test("prefixes the label and keeps values as parameters", () => {
    const sql = namedSql(
      "licenseCounts"
    )`SELECT id FROM "License" WHERE "orgId" = ${"org_1"} AND x = ${2}`;

    expect(sql.values).toEqual(["org_1", 2]);
    expect(sql.sql).toBe(
      '/* label: licenseCounts */ SELECT id FROM "License" WHERE "orgId" = ? AND x = ?'
    );
    expect(describeRawSql(readRawSqlText([sql]) ?? "")).toBe("licenseCounts");
  });
});
