import { describe, expect, test } from "bun:test";

import { describeRawSql } from "../src/core/describeRawSql";

describe("describeRawSql", () => {
  test("a leading label comment wins", () => {
    expect(
      describeRawSql(
        `/* label: orgDashboardCombinedCounts */ SELECT 1 FROM "License"`
      )
    ).toBe("orgDashboardCombinedCounts");
    expect(describeRawSql(`\n  -- label: tag usage counts\nSELECT 1`)).toBe(
      "tag usage counts"
    );
  });

  test("a comment that is not a label is ignored", () => {
    expect(describeRawSql(`/* tag count */ SELECT count(*) FROM "Tag"`)).toBe(
      "SELECT Tag"
    );
  });

  test("names the tables a SELECT reads, in order, deduped", () => {
    expect(
      describeRawSql(`
        SELECT l.id FROM "License" l
        JOIN "Employee" e ON e.id = l."employeeId"
        LEFT JOIN public."Organization" o ON o.id = e."orgId"
        WHERE l.id IN (SELECT "licenseId" FROM "License" WHERE x = $1)
      `)
    ).toBe("SELECT License, Employee, Organization");
  });

  test("caps the table list", () => {
    expect(
      describeRawSql(
        `SELECT 1 FROM "A" JOIN "B" ON true JOIN "C" ON true JOIN "D" ON true JOIN "E" ON true JOIN "F" ON true`
      )
    ).toBe("SELECT A, B, C, D +2 more");
  });

  test("writes name their target table", () => {
    expect(describeRawSql(`INSERT INTO "AuditLog" ("id") VALUES ($1)`)).toBe(
      "INSERT AuditLog"
    );
    expect(
      describeRawSql(`UPDATE "CourseProgress" SET "lastAccessedAt" = $1`)
    ).toBe("UPDATE CourseProgress");
    expect(describeRawSql(`DELETE FROM "Session" WHERE id = $1`)).toBe(
      "DELETE Session"
    );
    expect(
      describeRawSql(
        `INSERT INTO "Tag" (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET name = $2`
      )
    ).toBe("INSERT Tag");
  });

  test("WITH resolves to the main statement and skips CTE names", () => {
    expect(
      describeRawSql(`
        WITH recent AS (SELECT id FROM "License"),
        flagged AS MATERIALIZED (SELECT id FROM "ComplianceCheck")
        UPDATE "Employee" SET x = 1 FROM recent JOIN flagged ON true
      `)
    ).toBe("UPDATE Employee, License, ComplianceCheck");
  });

  test("functions, subqueries and FROM inside expressions are not tables", () => {
    expect(
      describeRawSql(`
        SELECT EXTRACT(EPOCH FROM t."createdAt"), SUBSTRING(t.name FROM 1)
        FROM unnest($1::text[]) AS u(id)
        JOIN LATERAL (SELECT 1) s ON true
        JOIN "Tag" t ON t.id = u.id
        WHERE t.a IS DISTINCT FROM t.b
      `)
    ).toBe("SELECT Tag");
  });

  test("a row lock is not read as an UPDATE of another table", () => {
    expect(
      describeRawSql(
        `SELECT id FROM "Job" WHERE x = 1 FOR UPDATE OF "Job" SKIP LOCKED`
      )
    ).toBe("SELECT Job");
  });

  test("text inside strings and comments is ignored", () => {
    expect(
      describeRawSql(
        `SELECT 'FROM "Fake"' AS x -- FROM "Other"\n FROM "Real" /* JOIN "Nope" */`
      )
    ).toBe("SELECT Real");
  });

  test("with no table, the first function call names it", () => {
    expect(
      describeRawSql(`SELECT set_config('app.audit_actor', $1, true)`)
    ).toBe("SELECT set_config");
    expect(describeRawSql(`SELECT 1`)).toBe("SELECT");
    expect(describeRawSql(`   `)).toBeUndefined();
  });
});
