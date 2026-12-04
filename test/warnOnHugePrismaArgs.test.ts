import { afterEach, describe, expect, spyOn, test } from "bun:test";

import {
  describeRelationTree,
  pickSourceFrames,
  readHugeArgsThreshold,
  warnOnHugePrismaArgs,
} from "../src/prisma/warnOnHugePrismaArgs";

describe("huge Prisma args warning", () => {
  afterEach(() => {
    delete process.env.PRISMA_HUGE_ARGS_WARN_CHARS;
  });

  test("is off unless the variable is a positive number", () => {
    expect(readHugeArgsThreshold(undefined)).toBeNull();
    expect(readHugeArgsThreshold("")).toBeNull();
    expect(readHugeArgsThreshold("0")).toBeNull();
    expect(readHugeArgsThreshold("abc")).toBeNull();
    expect(readHugeArgsThreshold("4000")).toBe(4000);
  });

  test("writes the relation tree of include and select", () => {
    const args = {
      where: { id: "x" },
      include: {
        employee: { include: { org: true } },
        notes: { select: { id: true, createdBy: true } },
        skipped: false,
      },
    };
    expect(describeRelationTree(args)).toBe(
      "employee{org},notes{id,createdBy}"
    );
  });

  test("keeps only src frames, shortened", () => {
    const stack = [
      "Error",
      "    at run (/app/node_modules/@prisma/client/x.js:1:1)",
      "    at warn (/app/src/lib/prisma/extensions/query-stats/warnOnHugePrismaArgs.ts:5:5)",
      "    at loadRuns (/app/src/services/orders/loadRuns.ts:12:3)",
    ].join("\n");
    expect(pickSourceFrames(stack)).toEqual([
      "loadRuns (src/services/orders/loadRuns.ts:12:3)",
    ]);
  });

  test("stays silent when off or small, prints once when huge", () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      warnOnHugePrismaArgs("Note", "findMany", { include: { org: true } });
      expect(warn).not.toHaveBeenCalled();

      process.env.PRISMA_HUGE_ARGS_WARN_CHARS = "50";
      warnOnHugePrismaArgs("Note", "findMany", { include: { org: true } });
      expect(warn).not.toHaveBeenCalled();

      warnOnHugePrismaArgs("Note", "findMany", {
        where: { id: { in: Array.from({ length: 30 }, (_, i) => `id-${i}`) } },
        include: { org: true },
      });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain(
        "[prisma-huge-args] Note.findMany"
      );
      expect(String(warn.mock.calls[0]?.[0])).toContain("relations: org;");
    } finally {
      warn.mockRestore();
    }
  });

  test("never throws on args that cannot be serialised", () => {
    process.env.PRISMA_HUGE_ARGS_WARN_CHARS = "1";
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() =>
      warnOnHugePrismaArgs("Note", "findMany", circular)
    ).not.toThrow();
  });

});
