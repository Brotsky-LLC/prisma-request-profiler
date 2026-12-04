/**
 * the `/* label: … *\/` comment that names a raw SQL statement in
 * the DB Queries tool (read back by `describeRawSql`) and in Postgres logs.
 *
 * The name is spliced into SQL text, not sent as a parameter, so anything that
 * could end the comment or the line (any `*`, line breaks) is removed and
 * whitespace is collapsed. A name with nothing left is a programming error.
 */
export const rawSqlLabelComment = (name: string): string => {
  const cleaned = name.replace(/\*/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length === 0) {
    throw new Error("A raw SQL label needs a non-empty name.");
  }
  return `/* label: ${cleaned} */ `;
};
