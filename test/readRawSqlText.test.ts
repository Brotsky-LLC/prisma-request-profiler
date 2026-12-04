import { describe, expect, test } from "bun:test";

import { readRawSqlText } from "../src/core/readRawSqlText";

describe("readRawSqlText", () => {
  test("tagged template args join with numbered placeholders", () => {
    expect(
      readRawSqlText([["SELECT * FROM t WHERE a = ", " AND b = ", ""], 1, 2])
    ).toBe("SELECT * FROM t WHERE a = $1 AND b = $2");
  });

  test("a Prisma.sql object and an Unsafe string are read", () => {
    expect(readRawSqlText([{ strings: ["SELECT ", ""], values: [1] }])).toBe(
      "SELECT $1"
    );
    expect(readRawSqlText(["SELECT 1", "ignored"])).toBe("SELECT 1");
  });

  test("unknown shapes give undefined, never a value", () => {
    expect(readRawSqlText([42])).toBeUndefined();
    expect(readRawSqlText(undefined)).toBeUndefined();
    expect(readRawSqlText([[1, 2]])).toBeUndefined();
  });
});
