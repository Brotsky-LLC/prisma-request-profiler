/**
 * one query's name in the DB Queries tool's per-query list:
 * `License.findMany`, or for raw SQL `$raw.$queryRaw (SELECT License, Employee)`
 * (unlabelled raw stays `$raw.$queryRaw`).
 *
 * Pure and dependency-free: the debug bar and its prompts both use it.
 */
export const queryRecordName = (query: {
  model: string | null;
  action: string;
  label?: string;
}): string => {
  const base = `${query.model ?? "$raw"}.${query.action}`;
  return query.model === null && query.label
    ? `${base} (${query.label})`
    : base;
};
