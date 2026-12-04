import type { QueryStatsEntry } from "../apollo/queryStatsStore";
import { queryRecordName } from "../core/queryRecordName";
import { formatCount } from "../util/format";
import { formatMillis } from "../util/format";
import { setupStepLabel } from "./setupStepLabels";

/**
 * "Debug with AI" prompt lines for the time spent before the
 * operation's first resolver: fresh-server start-up, each request-setup step
 * and the setup Prisma queries. Without them the prompt showed "1 query,
 * 3 ms" for a 294 ms request and sent the reader hunting for N+1s.
 * Returns no lines for a server that predates these fields.
 */
export const buildSetupPromptLines = (entry: QueryStatsEntry): string[] => {
  const phases = entry.serverPhases;
  const setup = entry.setup;
  if (!phases && !setup) return [];

  const lines = [
    "",
    "Before the resolver ran (not included in the stats above):",
  ];
  if (phases) {
    if (phases.isFirstRequestOnInstance) {
      lines.push("- This was the first request on a freshly started server.");
    }
    if (phases.handlerToExecuteMs !== null) {
      lines.push(
        `- Total wait before the first resolver: ${formatMillis(phases.handlerToExecuteMs)}`
      );
    }
    if (phases.schemaModuleEvalMs !== null) {
      lines.push(`- Code load: ${formatMillis(phases.schemaModuleEvalMs)}`);
    }
    if (phases.toSchemaMs !== null) {
      lines.push(`- Schema build: ${formatMillis(phases.toSchemaMs)}`);
    }
    const setupMs = setup?.contextBuildMs ?? phases.createContextMs;
    if (setupMs !== null) {
      lines.push(`- Request setup (createContext): ${formatMillis(setupMs)}`);
    }
  }
  if (setup) {
    const steps = Object.entries(setup.steps);
    if (steps.length > 0) {
      lines.push(
        "",
        "Request setup steps (↳ steps are part of the one above):"
      );
      for (const [step, ms] of steps) {
        lines.push(`- ${setupStepLabel(step)}: ${formatMillis(ms)}`);
      }
    }
    lines.push(
      "",
      `Request setup Prisma queries: ${formatCount(setup.queryCount)} (${formatMillis(setup.dbWallMs)} DB wall, ${formatMillis(setup.dbTotalMs)} summed)`,
      ...setup.queries.map(
        (query, index) =>
          `${index + 1}. ${queryRecordName(query)} — ${formatMillis(query.durationMs)}`
      )
    );
  }
  return lines;
};
