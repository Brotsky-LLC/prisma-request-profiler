import { rawSqlLabelComment } from "./rawSqlLabelComment";

type NonEmptyName<N extends string> = N extends "" ? never : N;

/**
 * `namedSql` for the `Unsafe` raw calls, which take SQL text:
 *
 * ```ts
 * await tx.$executeRawUnsafe(namedRawSqlText("bulkUpsertEmployees", sql), ...params);
 * ```
 *
 * Prepends the `/* label: … *\/` comment; the `$1…$n` parameters are untouched.
 */
export const namedRawSqlText = <N extends string>(
  name: NonEmptyName<N>,
  sql: string
): string => `${rawSqlLabelComment(name)}${sql}`;
