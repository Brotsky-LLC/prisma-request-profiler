import { raw, type Sql, sqltag } from "@prisma/client/runtime/client";

import { rawSqlLabelComment } from "./rawSqlLabelComment";

type NonEmptyName<N extends string> = N extends "" ? never : N;

/**
 * a raw SQL template with a required name, so the DB Queries
 * tool shows `$raw.$queryRaw (<name>)` instead of a guess from the tables:
 *
 * ```ts
 * await prismaClient.$queryRaw<Row[]>(
 *   namedSql("orgDashboardCombinedStatCounts")`SELECT … WHERE id = ${id}`
 * );
 * ```
 *
 * Values stay bound parameters exactly as with `Prisma.sql`; only the name is
 * written into the SQL text, as a leading `/* label: … *\/` comment (which
 * also shows in Postgres logs). For `$queryRawUnsafe` / `$executeRawUnsafe`
 * use `namedRawSqlText`. `bun run check:named-raw-sql` keeps new raw calls
 * named.
 */
export const namedSql =
  <N extends string>(name: NonEmptyName<N>) =>
  (
    strings: TemplateStringsArray,
    ...values: Parameters<typeof sqltag>[1][]
  ): Sql =>
    sqltag`${raw(rawSqlLabelComment(name))}${sqltag(strings, ...values)}`;
