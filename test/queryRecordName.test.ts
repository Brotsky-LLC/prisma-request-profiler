import { describe, expect, test } from "bun:test";

import { queryRecordModelKey } from "../src/core/queryRecordModelKey";
import { queryRecordName } from "../src/core/queryRecordName";

describe("query record names", () => {
  test("labelled raw SQL shows its label", () => {
    const raw = { model: null, action: "$queryRaw", label: "SELECT License" };
    expect(queryRecordName(raw)).toBe("$raw.$queryRaw (SELECT License)");
    expect(queryRecordModelKey(raw)).toBe("$raw (SELECT License)");
  });

  test("model and unlabelled raw queries are unchanged", () => {
    expect(queryRecordName({ model: "Tag", action: "findMany" })).toBe(
      "Tag.findMany"
    );
    expect(queryRecordModelKey({ model: "Tag" })).toBe("Tag");
    expect(queryRecordName({ model: null, action: "$executeRaw" })).toBe(
      "$raw.$executeRaw"
    );
    expect(queryRecordModelKey({ model: null })).toBe("$raw");
  });
});
