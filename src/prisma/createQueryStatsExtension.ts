import { Prisma } from "@prisma/client/extension";

import { runRecordedOperation } from "./runRecordedOperation";

/**
 * Creates a Prisma extension that times every model operation and records it
 * into the request-scoped query-stats collector (see
 * `src/lib/prisma/query-stats/collector.ts`).
 *
 * This measures *logical Prisma operations* — a single `findMany`/`update` is
 * counted once even though Prisma may emit more than one underlying SQL
 * statement (e.g. relation loads or an implicit transaction). That is the
 * meaningful "DB query" unit for spotting N+1 patterns per GraphQL operation.
 * Soft-delete operation rewrites are paired with the operation they rewrite so
 * each logical query records exactly once; see `runRecordedOperation` for the
 * mechanism (and why it cannot use `AsyncLocalStorage`).
 *
 * Raw operations (`$queryRaw`, `$executeRaw`, and their unsafe variants) are
 * client-level, not model operations, so `$allModels` never sees them — they
 * are instrumented explicitly below with `model: null` so services that
 * aggregate in SQL still show up in `dbTotalMs` / `prismaQueryCount`
 *.
 *
 * When no collector is active (background jobs, scripts, CLI), recording is a
 * no-op and the only overhead is a `Date.now()` diff, so it is safe to keep
 * enabled everywhere.
 */
export const createQueryStatsExtension = () => {
  return Prisma.defineExtension((client) => {
    return client.$extends({
      query: {
        $allModels: {
          async $allOperations({ model, operation, args, query }) {
            return runRecordedOperation({
              model: model ?? null,
              operation,
              args,
              run: () => query(args),
            });
          },
        },
        async $queryRaw({ operation, args, query }) {
          return runRecordedOperation({
            model: null,
            operation,
            args,
            run: () => query(args),
          });
        },
        async $queryRawUnsafe({ operation, args, query }) {
          return runRecordedOperation({
            model: null,
            operation,
            args,
            run: () => query(args),
          });
        },
        async $executeRaw({ operation, args, query }) {
          return runRecordedOperation({
            model: null,
            operation,
            args,
            run: () => query(args),
          });
        },
        async $executeRawUnsafe({ operation, args, query }) {
          return runRecordedOperation({
            model: null,
            operation,
            args,
            run: () => query(args),
          });
        },
      },
    });
  });
};
