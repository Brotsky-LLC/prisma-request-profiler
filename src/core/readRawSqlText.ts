/**
 * the SQL text of a raw Prisma operation, as its query-extension
 * callback receives it, or `undefined` when the shape is not recognised.
 *
 * Prisma 7 hands raw callbacks these `args` shapes:
 * - `` $queryRaw`…` `` / `$executeRaw` tagged template: `[strings, ...values]`,
 *   with nested `Prisma.sql` fragments already flattened into `strings`.
 * - `$queryRaw(Prisma.sql…)`: `[Sql]`, an object carrying `strings`.
 * - `$queryRawUnsafe(sql, ...values)`: `[sql, ...values]`.
 *
 * Template pieces are joined with `$1`, `$2`, … so a value never becomes part
 * of the text (and never reaches a label).
 */
const joinTemplateStrings = (
  strings: readonly unknown[]
): string | undefined =>
  strings.every((piece) => typeof piece === "string")
    ? strings
        .map((piece, index) => (index === 0 ? piece : `$${index}${piece}`))
        .join("")
    : undefined;

const readSqlPart = (part: unknown): string | undefined => {
  if (typeof part === "string") return part;
  if (Array.isArray(part)) return joinTemplateStrings(part);
  if (typeof part === "object" && part !== null) {
    const strings = (part as { strings?: unknown }).strings;
    if (Array.isArray(strings)) return joinTemplateStrings(strings);
    const sql = (part as { sql?: unknown }).sql;
    if (typeof sql === "string") return sql;
  }
  return undefined;
};

export const readRawSqlText = (args: unknown): string | undefined =>
  Array.isArray(args) ? readSqlPart(args[0]) : readSqlPart(args);
