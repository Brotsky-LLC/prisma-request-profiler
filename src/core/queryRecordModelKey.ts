/**
 * the "model" a query is grouped under in the DB Queries tool's
 * per-model breakdown. Model queries keep their Prisma model; a raw query is
 * `$raw (SELECT License, Employee)` when it carries a label, so different raw
 * statements are counted apart instead of all landing on `$raw`.
 *
 * Pure and dependency-free: the GraphQL server and the debug bar both use it.
 */
export const queryRecordModelKey = (query: {
  model: string | null;
  label?: string;
}): string => query.model ?? (query.label ? `$raw (${query.label})` : "$raw");
