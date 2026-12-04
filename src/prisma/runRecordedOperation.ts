import { getActiveQueryStatsCollector } from "../core/collector";
import { describeRawSql } from "../core/describeRawSql";
import { readRawSqlText } from "../core/readRawSqlText";

import { runTracedPrismaOperation } from "./runTracedPrismaOperation";
import { warnOnHugePrismaArgs } from "./warnOnHugePrismaArgs";

/**
 * The operation rewrites `prisma-extension-soft-delete` performs by issuing a
 * fresh top-level client call from inside the original operation (the
 * `operationChanged` branch of `createSoftDeleteExtension`). Only these
 * outer-action -> re-entrant-action pairs are suppressed from recording;
 * every other nested client call (e.g. the compliance-checks extension's
 * prefetch reads) is a real query and must still be counted.
 */
export const SOFT_DELETE_REWRITES: Readonly<Record<string, string>> = {
  findUnique: "findFirst",
  findUniqueOrThrow: "findFirstOrThrow",
  delete: "update",
  deleteMany: "updateMany",
};

/**
 * String key the patched `prisma-extension-soft-delete` stamps onto the args
 * root of a re-issued operation rewrite, carrying the original operation name
 * (see `patches/prisma-extension-soft-delete@2.0.1.patch`). A string
 * key is the only channel that survives the trip: Prisma 7 strips both the
 * caller's `AsyncLocalStorage` context and symbol-keyed properties between
 * extension callbacks, but string-keyed args flow through verbatim. This
 * extension is the outermost one, so it sees the marker first and deletes it
 * before any downstream extension or the query engine can reject it as an
 * unknown argument.
 */
export const SOFT_DELETE_REWRITE_MARKER = "__queryStatsSoftDeleteRewriteOf";

/**
 * Reads and removes the rewrite marker from `args`. Returns the original
 * operation name the marker carried, or `undefined` when `args` is unmarked.
 * The marker must be stripped even when no collector is active — it must never
 * reach Prisma's arg validation.
 */
const consumeRewriteMarker = (args: unknown): string | undefined => {
  if (typeof args !== "object" || args === null) {
    return undefined;
  }

  const record = args as Record<string, unknown>;
  if (!(SOFT_DELETE_REWRITE_MARKER in record)) {
    return undefined;
  }

  const rewriteOf = record[SOFT_DELETE_REWRITE_MARKER];
  delete record[SOFT_DELETE_REWRITE_MARKER];
  return typeof rewriteOf === "string" ? rewriteOf : undefined;
};

// A label is debug-only, so a parser bug on an untested SQL shape returns no
// label instead of failing the real query.
const labelRawOperation = (args: unknown): string | undefined => {
  try {
    const sql = readRawSqlText(args);
    return sql === undefined ? undefined : describeRawSql(sql);
  } catch {
    return undefined;
  }
};

type RecordedOperationArgs<T> = {
  /** Prisma model name, or `null` for raw / client-level operations. */
  model: string | null;
  /** Prisma operation name, e.g. `findMany`, `findUnique`. */
  operation: string;
  /** The operation's args, checked (and cleaned) for the rewrite marker. */
  args: unknown;
  /** Executes the underlying operation (the extension's `query(args)`). */
  run: () => Promise<T>;
};

/**
 * Times one Prisma operation and records it into the active query-stats
 * collector, so that each *logical* query records exactly once.
 *
 * `prisma-extension-soft-delete` rewrites operations (`findUnique` ->
 * `findFirst`, `delete` -> `update`) by re-issuing a fresh top-level client
 * call from inside the original one; that re-issued call passes back through
 * this extension. Recording it too would double-count the logical query in
 * both `queryCount` and `dbTotalMs` — and since the outer duration spans the
 * inner, `dbTotalMs` could exceed the request's wall time.
 *
 * Re-entrancy detection cannot use `AsyncLocalStorage` (Prisma 7 invokes the
 * re-issued call's extension callback without the caller's ALS context), and
 * pairing by (model, action) counters is racy — an unrelated same-model
 * `findFirst` running concurrently with an un-rewritten `findUnique` could be
 * cross-paired and wrongly suppressed . Instead the pairing
 * is deterministic and per-call: the patched soft-delete extension stamps
 * every re-issued rewrite with {@link SOFT_DELETE_REWRITE_MARKER}, and a call
 * is suppressed exactly when it carries a marker naming an operation whose
 * known rewrite is this call's operation. Unmarked operations — however they
 * interleave — are always recorded, so no unrelated query can ever be
 * suppressed, and the marker exists only on calls soft-delete itself issued,
 * so no rewrite is ever double-recorded.
 */
export const runRecordedOperation = async <T>({
  model,
  operation,
  args,
  run,
}: RecordedOperationArgs<T>): Promise<T> => {
  // Always strip the marker, even with no active collector: it is transport
  // between the patched soft-delete extension and this one, not a real arg.
  const rewriteOf = consumeRewriteMarker(args);

  if (
    rewriteOf !== undefined &&
    SOFT_DELETE_REWRITES[rewriteOf] === operation
  ) {
    // Soft-delete's re-issue of an in-flight operation: the same logical
    // query, recorded once by that operation with a duration spanning both.
    // Do not emit a second APM span either.
    return run();
  }

  // CI only (off unless PRISMA_HUGE_ARGS_WARN_CHARS is set).
  warnOnHugePrismaArgs(model, operation, args);

  return runTracedPrismaOperation({
    model,
    operation,
    run: async () => {
      const collector = getActiveQueryStatsCollector();
      if (!collector) {
        return run();
      }

      // raw SQL gets a label from its text (`describeRawSql`).
      const label = model === null ? labelRawOperation(args) : undefined;
      const startedAt = Date.now();
      const startOffsetMs = startedAt - collector.startedAt;
      try {
        return await run();
      } finally {
        collector.record({
          model,
          action: operation,
          label,
          startOffsetMs,
          durationMs: Date.now() - startedAt,
        });
      }
    },
  });
};
