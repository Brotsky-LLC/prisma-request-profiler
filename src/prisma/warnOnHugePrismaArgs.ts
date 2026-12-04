/**
 * names the app code behind a huge Prisma call.
 *
 * The CI browser-test runs showed a few generated queries that read 28 to 42
 * tables in one statement and cost Postgres up to 5 GB of memory to parse.
 * The database log shows the statement but not who sent it. When
 * `PRISMA_HUGE_ARGS_WARN_CHARS` is set (only the CI browser-test workflow
 * sets it) a call whose args serialise to at least that many characters
 * prints one `[prisma-huge-args]` line: model.action, size, the relation tree
 * the call asks for, and the `src/` frames that called it.
 *
 * Off when the variable is unset, so production and local runs pay nothing,
 * and it never throws: a diagnostic must not break the real query.
 */
const MAX_TREE_DEPTH = 6;
const MAX_TREE_CHARS = 900;
const MAX_FRAMES = 8;
const RELATION_KEYS = ["include", "select"] as const;

export const readHugeArgsThreshold = (
  raw: string | undefined
): number | null => {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `include`/`select` nesting as `a{b{c},d}`; depth-capped. */
export const describeRelationTree = (args: unknown, depth = 0): string => {
  if (!isRecord(args) || depth >= MAX_TREE_DEPTH) {
    return "";
  }
  const parts: string[] = [];
  for (const key of RELATION_KEYS) {
    const level = args[key];
    if (!isRecord(level)) {
      continue;
    }
    for (const [name, value] of Object.entries(level)) {
      if (value === false) {
        continue;
      }
      const inner = describeRelationTree(value, depth + 1);
      parts.push(inner === "" ? name : `${name}{${inner}}`);
    }
  }
  return parts.join(",");
};

/** `src/` frames of a stack, without this module and Prisma/Node internals. */
export const pickSourceFrames = (stack: string | undefined): string[] =>
  (stack ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.includes("/src/") &&
        !line.includes("node_modules") &&
        !line.includes("query-stats/")
    )
    .slice(0, MAX_FRAMES)
    .map((line) =>
      line.replace(/^at\s+/, "").replace(/(\()?\/[^()\s]*?\/src\//, "$1src/")
    );

export const warnOnHugePrismaArgs = (
  model: string | null,
  operation: string,
  args: unknown
): void => {
  const threshold = readHugeArgsThreshold(
    process.env.PRISMA_HUGE_ARGS_WARN_CHARS
  );
  if (threshold === null) {
    return;
  }
  try {
    const size = JSON.stringify(args)?.length ?? 0;
    if (size < threshold) {
      return;
    }
    const tree = describeRelationTree(args).slice(0, MAX_TREE_CHARS);
    const frames = pickSourceFrames(new Error().stack).join(" <- ");
    console.warn(
      `[prisma-huge-args] ${model ?? "client"}.${operation} ${size} chars; relations: ${tree || "(none)"}; callers: ${frames || "(none)"}`
    );
  } catch {
    // A diagnostic must never break the real query.
  }
};
