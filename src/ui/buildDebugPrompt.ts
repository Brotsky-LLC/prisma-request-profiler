import type {
  QueryStatRecord,
  QueryStatsEntry,
} from "../apollo/queryStatsStore";
import { queryRecordModelKey } from "../core/queryRecordModelKey";
import { queryRecordName } from "../core/queryRecordName";
import { formatCount } from "../util/format";
import { formatMillis } from "../util/format";
import { buildSetupPromptLines } from "./buildSetupPromptLines";

/**
 * Pure builders for the "Debug with AI" copy-pasteable prompts, mirroring
 * `buildInspectPrompt` in the shared `prompt-this-spot` package: assemble the
 * captured DB stats into a prompt an AI coding agent can act on directly.
 */

/** Trailing line the user fills in (or edits in the dialog) before copying. */
const REQUEST_PLACEHOLDER = "<describe your goal, or leave as-is>";

const requestLine = (request: string): string => {
  const trimmed = request.trim();
  return `What I want: ${trimmed.length > 0 ? trimmed : REQUEST_PLACEHOLDER}`;
};

/** Lines describing the operation's variables, or a one-line "none" note. */
const variablesLines = (variables: Record<string, unknown>): string[] =>
  Object.keys(variables).length > 0
    ? ["Variables:", "```json", JSON.stringify(variables, null, 2), "```"]
    : ["Variables: (none)"];

/** Per-model aggregate lines, sorted by count descending. */
const byModelLines = (queries: QueryStatRecord[]): string[] => {
  const byModel = new Map<string, { count: number; totalMs: number }>();
  for (const query of queries) {
    const key = queryRecordModelKey(query);
    const entry = byModel.get(key) ?? { count: 0, totalMs: 0 };
    entry.count += 1;
    entry.totalMs += query.durationMs;
    byModel.set(key, entry);
  }
  return [...byModel.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .map(
      ([model, { count, totalMs }]) =>
        `- ${model}: ${formatCount(count)} queries, ${formatMillis(totalMs)} total`
    );
};

export interface OperationDebugPromptInput {
  entry: QueryStatsEntry;
  /** Free-text goal from the dialog; empty falls back to the placeholder. */
  request: string;
}

/**
 * Prompt asking an AI agent to debug/optimize a whole GraphQL operation's DB
 * usage: full stats, per-model aggregate, and the ordered query list so N+1
 * patterns and dominant queries are visible.
 */
export const buildOperationDebugPrompt = ({
  entry,
  request,
}: OperationDebugPromptInput): string =>
  [
    `I'm profiling the GraphQL ${entry.operationType.toLowerCase()} "${entry.operationName}" in our app (Next.js + GraphQL Yoga + Prisma with a soft-delete extension) and want to reduce its database load.`,
    "",
    ...variablesLines(entry.variables),
    "",
    "Observed stats for one execution:",
    `- Prisma queries: ${formatCount(entry.prismaQueryCount)}`,
    `- DB wall time: ${formatMillis(entry.dbWallMs)}`,
    `- Summed DB work: ${formatMillis(entry.dbTotalMs)}`,
    `- Total request time: ${formatMillis(entry.requestTotalMs)}`,
    ...buildSetupPromptLines(entry),
    "",
    "Per-model breakdown:",
    ...byModelLines(entry.queries),
    "",
    "Every Prisma query, in completion order:",
    ...entry.queries.map(
      (query, index) =>
        `${index + 1}. ${queryRecordName(query)} — ${formatMillis(query.durationMs)}`
    ),
    "",
    "Please:",
    "- Identify likely N+1 patterns (the same model+action repeated many times) and suggest batching fixes (`include`/`in` queries, nested reads, or a DataLoader).",
    "- Flag any single query that dominates DB wall time or summed DB work and suggest how to make it cheaper.",
    `- Point me to the resolver/service code paths to inspect for the "${entry.operationName}" operation.`,
    ...(entry.setup || entry.serverPhases
      ? [
          "- If the request took much longer than its DB time, use the before-the-resolver breakdown to say where the rest went.",
        ]
      : []),
    "",
    requestLine(request),
  ].join("\n");

export interface QueryDebugPromptInput {
  entry: QueryStatsEntry;
  query: QueryStatRecord;
  /** 1-based position of the query within the operation. */
  position: number;
  /** Free-text goal from the dialog; empty falls back to the placeholder. */
  request: string;
}

/**
 * Prompt asking an AI agent to optimize one specific Prisma query, with just
 * enough parent-operation context to judge whether batching applies.
 */
export const buildQueryDebugPrompt = ({
  entry,
  query,
  position,
  request,
}: QueryDebugPromptInput): string => {
  const siblingCount = entry.queries.filter(
    (candidate) =>
      candidate.model === query.model &&
      candidate.action === query.action &&
      candidate.label === query.label
  ).length;

  return [
    `In our app's GraphQL ${entry.operationType.toLowerCase()} "${entry.operationName}" (Next.js + GraphQL Yoga + Prisma with a soft-delete extension), one Prisma query stands out and I want help optimizing it.`,
    "",
    ...variablesLines(entry.variables),
    "",
    `- Query #${position} of ${formatCount(entry.prismaQueryCount)}: ${queryRecordName(query)}`,
    `- Duration: ${formatMillis(query.durationMs)}`,
    `- Same ${query.label ? "model+action+label" : "model+action"} appears ${formatCount(siblingCount)}x in this operation`,
    `- Parent operation totals: ${formatCount(entry.prismaQueryCount)} queries, ${formatMillis(entry.dbWallMs)} DB wall time, ${formatMillis(entry.dbTotalMs)} summed DB work, ${formatMillis(entry.requestTotalMs)} request time`,
    "",
    "Please:",
    "- Suggest how to make this query cheaper (missing index, narrower `select`, avoiding over-fetching relations).",
    "- If the same model+action repeats, propose batching the calls (an `in` query, nested `include`, or a DataLoader) instead of per-row lookups.",
    `- Point me to where the "${entry.operationName}" resolver likely issues this query.`,
    "",
    requestLine(request),
  ].join("\n");
};
