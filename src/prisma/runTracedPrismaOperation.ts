import { SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";

/**
 * Wraps one logical Prisma operation in an OTel client span tagged
 * `db.system=postgresql` so an APM backend can attribute query latency.
 *
 * Does not set `db.statement` or args — those can carry PII and explode
 * span size. Model + operation is enough to confirm N+1 patterns
 *. When `@vercel/otel` is not registered (local/dev), the
 * API no-op tracer makes this a cheap pass-through.
 */
export const runTracedPrismaOperation = async <T>({
  model,
  operation,
  run,
}: {
  model: string | null;
  operation: string;
  run: () => Promise<T>;
}): Promise<T> => {
  const table = model ?? "raw";
  return trace.getTracer("prisma").startActiveSpan(
    `prisma.${table}.${operation}`,
    {
      kind: SpanKind.CLIENT,
      attributes: {
        "db.system": "postgresql",
        "db.operation": operation,
        "db.sql.table": table,
        "db.prisma.model": table,
        "db.prisma.operation": operation,
      },
    },
    async (span) => {
      try {
        return await run();
      } catch (error) {
        span.recordException(
          error instanceof Error ? error : new Error(String(error))
        );
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        span.end();
      }
    }
  );
};
