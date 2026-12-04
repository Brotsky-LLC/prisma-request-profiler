/**
 * a short, human label for one raw SQL statement, so the debug
 * bar's DB Queries tool can say `SELECT License, Employee` instead of every
 * raw query reading `$raw.$queryRaw`.
 *
 * Two sources, in order:
 *
 * 1. **A name the caller wrote.** A leading SQL comment
 *    `/* label: orgDashboardCombinedCounts *\/` (or `-- label: …`) is used
 *    as-is. The comment travels to Postgres too, so the same name shows in
 *    database logs. Use it where the tables alone do not say what the query is
 *    for.
 * 2. **Worked out from the SQL.** The statement kind (`SELECT`, `INSERT`,
 *    `UPDATE`, `DELETE`, …) plus the tables it reads or writes, in the order
 *    they first appear (a write's target first), without CTE names,
 *    subqueries or functions. With no
 *    table, the first function it calls (`SELECT set_config`).
 *
 * Only the first {@link MAX_SCANNED_CHARS} characters are read, so a bulk
 * `VALUES` list costs nothing extra. Returns `undefined` for empty SQL.
 */

const MAX_SCANNED_CHARS = 20_000;
const MAX_LABEL_CHARS = 120;
const MAX_TABLES = 4;

const CALLER_LABEL =
  /^\s*(?:\/\*\s*label:\s*([^*]+?)\s*\*\/|--\s*label:\s*([^\n\r]+?)\s*(?:[\n\r]|$))/i;

const STATEMENT_KEYWORDS = new Set([
  "SELECT",
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
]);

/** Words that can follow FROM / JOIN / INTO / UPDATE but are not a table. */
const NOT_A_TABLE = new Set([
  "SET",
  "SELECT",
  "VALUES",
  "LATERAL",
  "ONLY",
  "WITH",
  "DEFAULT",
  // `SELECT … FOR UPDATE OF t SKIP LOCKED / NOWAIT`
  "OF",
  "SKIP",
  "NOWAIT",
]);

/** Functions whose argument list uses `FROM` without naming a table. */
const FROM_INSIDE_FUNCTION = new Set([
  "EXTRACT",
  "SUBSTRING",
  "TRIM",
  "OVERLAY",
  "POSITION",
]);

const TABLE_INTRODUCERS = new Set(["FROM", "JOIN", "INTO", "UPDATE"]);

/** Comments and string literals removed; quoted identifiers kept. */
const stripCommentsAndStrings = (sql: string): string =>
  sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n\r]*/g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");

const TOKEN = /"(?:[^"]|"")+"|[A-Za-z_][\w$]*|[(),.]/g;

const isIdentifier = (token: string | undefined): token is string =>
  token !== undefined && /^(?:"|[A-Za-z_])/.test(token);

const unquote = (token: string): string =>
  token.startsWith('"') ? token.slice(1, -1).replace(/""/g, '"') : token;

/** `schema.table` → `table`; returns the name and the index after it. */
const readQualifiedName = (
  tokens: string[],
  start: number
): { name: string; next: number } => {
  let index = start;
  let name = unquote(tokens[index]);
  while (tokens[index + 1] === "." && isIdentifier(tokens[index + 2])) {
    index += 2;
    name = unquote(tokens[index]);
  }
  return { name, next: index + 1 };
};

const collectCteNames = (tokens: string[]): Set<string> => {
  const names = new Set<string>();
  for (let i = 0; i + 2 < tokens.length; i++) {
    if (!isIdentifier(tokens[i]) || tokens[i + 1].toUpperCase() !== "AS") {
      continue;
    }
    const after = tokens[i + 2].toUpperCase();
    if (after === "(" || after === "MATERIALIZED" || after === "NOT") {
      names.add(unquote(tokens[i]));
    }
  }
  return names;
};

/**
 * The first top-level statement keyword and its token index; `WITH …`
 * resolves to the main statement after its CTEs.
 */
const findStatementKind = (
  tokens: string[]
): { kind: string; index: number } | undefined => {
  const first = tokens[0]?.toUpperCase();
  if (first === undefined || !isIdentifier(tokens[0])) return undefined;
  if (first !== "WITH") return { kind: first, index: 0 };

  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === "(") depth += 1;
    else if (token === ")") depth -= 1;
    else if (depth === 0 && STATEMENT_KEYWORDS.has(token.toUpperCase())) {
      return { kind: token.toUpperCase(), index: i };
    }
  }
  return { kind: "WITH", index: 0 };
};

/** `INSERT INTO t` / `UPDATE t` / `DELETE FROM t`: the table written to. */
const findWriteTarget = (
  tokens: string[],
  kind: string,
  index: number
): string | undefined => {
  let start = index + 1;
  if (kind === "INSERT" || kind === "DELETE") start += 1;
  else if (kind !== "UPDATE") return undefined;
  if (tokens[start]?.toUpperCase() === "ONLY") start += 1;
  return isIdentifier(tokens[start])
    ? readQualifiedName(tokens, start).name
    : undefined;
};

const collectTables = (tokens: string[]): string[] => {
  const cteNames = collectCteNames(tokens);
  const tables: string[] = [];
  const openers: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === "(") {
      openers.push((tokens[i - 1] ?? "").toUpperCase());
      continue;
    }
    if (token === ")") {
      openers.pop();
      continue;
    }

    const upper = token.toUpperCase();
    if (!TABLE_INTRODUCERS.has(upper)) continue;
    if (
      upper === "FROM" &&
      (tokens[i - 1]?.toUpperCase() === "DISTINCT" ||
        FROM_INSIDE_FUNCTION.has(openers.at(-1) ?? ""))
    ) {
      continue;
    }

    let start = i + 1;
    if (tokens[start]?.toUpperCase() === "ONLY") start += 1;
    const candidate = tokens[start];
    if (!isIdentifier(candidate)) continue;
    if (
      !candidate.startsWith('"') &&
      NOT_A_TABLE.has(candidate.toUpperCase())
    ) {
      continue;
    }

    const { name, next } = readQualifiedName(tokens, start);
    // `FROM unnest(…)` / `FROM generate_series(…)` is a function, not a table.
    if (tokens[next] === "(") continue;
    if (cteNames.has(name) || tables.includes(name)) continue;
    tables.push(name);
  }

  return tables;
};

const findFirstFunctionCall = (tokens: string[]): string | undefined => {
  for (let i = 1; i < tokens.length; i++) {
    if (tokens[i] === "(" && isIdentifier(tokens[i - 1])) {
      const name = unquote(tokens[i - 1]);
      if (!STATEMENT_KEYWORDS.has(name.toUpperCase())) return name;
    }
  }
  return undefined;
};

const clip = (label: string): string =>
  label.length > MAX_LABEL_CHARS
    ? `${label.slice(0, MAX_LABEL_CHARS - 1)}…`
    : label;

export const describeRawSql = (sql: string): string | undefined => {
  const scanned = sql.slice(0, MAX_SCANNED_CHARS);

  const callerLabel = CALLER_LABEL.exec(scanned);
  const named = callerLabel?.[1] ?? callerLabel?.[2];
  if (named) return clip(named.trim());

  const tokens = stripCommentsAndStrings(scanned).match(TOKEN) ?? [];
  const statement = findStatementKind(tokens);
  if (statement === undefined) return undefined;
  const { kind, index } = statement;

  // A write leads with the table it writes, ahead of the ones its CTEs read.
  const target = findWriteTarget(tokens, kind, index);
  const tables = collectTables(tokens);
  if (target !== undefined && tables.includes(target)) {
    tables.splice(tables.indexOf(target), 1);
    tables.unshift(target);
  }
  if (tables.length > 0) {
    const shown = tables.slice(0, MAX_TABLES).join(", ");
    const more =
      tables.length > MAX_TABLES ? ` +${tables.length - MAX_TABLES} more` : "";
    return clip(`${kind} ${shown}${more}`);
  }

  const fn = findFirstFunctionCall(tokens);
  return clip(fn ? `${kind} ${fn}` : kind);
};
