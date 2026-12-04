import { describe, expect, mock, test } from "bun:test";

type StartedSpan = {
  name: string;
  attributes: Record<string, unknown>;
  ended: boolean;
  exceptions: Error[];
  status: { code: number } | undefined;
};

const started: StartedSpan[] = [];

mock.module("@opentelemetry/api", () => ({
  SpanKind: { CLIENT: 2 },
  SpanStatusCode: { ERROR: 2 },
  trace: {
    getTracer: () => ({
      startActiveSpan: (
        name: string,
        options: { attributes?: Record<string, unknown> },
        fn: (span: {
          recordException: (error: Error) => void;
          setStatus: (status: { code: number }) => void;
          end: () => void;
        }) => Promise<unknown>
      ) => {
        const span: StartedSpan = {
          name,
          attributes: options.attributes ?? {},
          ended: false,
          exceptions: [],
          status: undefined,
        };
        started.push(span);
        return fn({
          recordException: (error) => {
            span.exceptions.push(error);
          },
          setStatus: (status) => {
            span.status = status;
          },
          end: () => {
            span.ended = true;
          },
        });
      },
    }),
  },
}));

import {
  runRecordedOperation,
  SOFT_DELETE_REWRITE_MARKER,
} from "../src/prisma/runRecordedOperation";
import { runTracedPrismaOperation } from "../src/prisma/runTracedPrismaOperation";

describe("Prisma OTel spans", () => {
  test("tags a logical Prisma op with db.system=postgresql", async () => {
    started.length = 0;
    const result = await runTracedPrismaOperation({
      model: "FleetVehicle",
      operation: "findMany",
      run: async () => "ok",
    });

    expect(result).toBe("ok");
    expect(started).toHaveLength(1);
    expect(started[0]?.name).toBe("prisma.FleetVehicle.findMany");
    expect(started[0]?.attributes["db.system"]).toBe("postgresql");
    expect(started[0]?.attributes["db.operation"]).toBe("findMany");
    expect(started[0]?.attributes["db.sql.table"]).toBe("FleetVehicle");
    expect(started[0]?.ended).toBe(true);
  });

  test("records exceptions on a failed Prisma op", async () => {
    started.length = 0;
    await expect(
      runTracedPrismaOperation({
        model: null,
        operation: "queryRaw",
        run: async () => {
          throw new Error("boom");
        },
      })
    ).rejects.toThrow("boom");

    expect(started).toHaveLength(1);
    expect(started[0]?.name).toBe("prisma.raw.queryRaw");
    expect(started[0]?.exceptions[0]?.message).toBe("boom");
    expect(started[0]?.status?.code).toBe(2);
    expect(started[0]?.ended).toBe(true);
  });

  test("does not span a soft-delete rewrite re-issue", async () => {
    started.length = 0;
    await runRecordedOperation({
      model: "User",
      operation: "findFirst",
      args: {
        where: { id: "user_1" },
        [SOFT_DELETE_REWRITE_MARKER]: "findUnique",
      },
      run: async () => null,
    });

    expect(started).toHaveLength(0);
  });
});
