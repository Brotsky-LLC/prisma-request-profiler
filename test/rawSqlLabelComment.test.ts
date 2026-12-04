import { describe, expect, test } from "bun:test";

import { describeRawSql } from "../src/core/describeRawSql";
import { namedRawSqlText } from "../src/core/namedRawSqlText";
import { rawSqlLabelComment } from "../src/core/rawSqlLabelComment";

describe("raw SQL name comments", () => {
  test("the comment round-trips through describeRawSql", () => {
    expect(rawSqlLabelComment("orgDashboardCombinedStatCounts")).toBe(
      "/* label: orgDashboardCombinedStatCounts */ "
    );
    expect(
      describeRawSql(
        namedRawSqlText("bulkUpsertEmployees", 'INSERT INTO "Employee"')
      )
    ).toBe("bulkUpsertEmployees");
  });

  test("a name cannot end the comment or the line", () => {
    const comment = rawSqlLabelComment("evil */ DROP TABLE x; --\nnext");
    expect(comment).toBe("/* label: evil / DROP TABLE x; -- next */ ");
    expect(comment.indexOf("*/")).toBe(comment.length - 3);
    expect(describeRawSql(`${comment}SELECT 1`)).toBe(
      "evil / DROP TABLE x; -- next"
    );
  });

  test("an empty name throws", () => {
    expect(() => rawSqlLabelComment(" * ")).toThrow();
  });
});
