/**
 * Identifies data-modifying Prisma operations in a set of recorded queries.
 *
 * Useful anywhere that must refuse to *replay* an operation, such as a
 * benchmark harness that runs a scenario many times or a test helper that
 * primes a cache by running the operation once before measuring it.
 *
 * Why this is needed at all: a GraphQL operation's *type* is a declaration, not
 * a guarantee. A field declared on `Query` can still have a resolver that
 * writes a row. Checking `OperationTypeNode` therefore catches mutations and
 * misses writeful queries entirely.
 */

/**
 * Prisma actions that modify data.
 *
 * `$queryRaw` is a read and is deliberately absent; `$executeRaw` is not. The
 * soft-delete extension rewrites `delete` into `update`, which is still a write
 * and is still listed, so a soft delete is caught either way.
 */
const WRITE_ACTIONS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
  "$executeRaw",
  "$executeRawUnsafe",
]);

/**
 * Returns distinct `model.action` labels for every write in `records`, or an
 * empty array when the operation was read-only.
 *
 * Detecting writes from what actually ran, rather than from a denylist of
 * known-writeful operation names, means a resolver that starts writing later is
 * caught the first time it is replayed instead of silently producing wrong
 * numbers until someone notices.
 */
export const findWriteActions = (
  records: readonly { model: string | null; action: string }[]
): string[] => [
  ...new Set(
    records
      .filter((record) => WRITE_ACTIONS.has(record.action))
      .map((record) => `${record.model ?? "raw"}.${record.action}`)
  ),
];
