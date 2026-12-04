"use client";

import type { QueryStatsEntry } from "../apollo/queryStatsStore";
import { queryRecordName } from "../core/queryRecordName";
import { formatCount } from "../util/format";
import { formatMillis } from "../util/format";
import { setupStepLabel } from "./setupStepLabels";

interface RequestSetupBreakdownProps {
  entry: QueryStatsEntry;
}

interface PhaseLine {
  label: string;
  ms: number;
}

const phaseLines = (entry: QueryStatsEntry): PhaseLine[] => {
  const phases = entry.serverPhases;
  if (!phases) return [];
  const lines: PhaseLine[] = [];
  if (phases.handlerToExecuteMs !== null) {
    lines.push({
      label: "Total wait before the first resolver",
      ms: phases.handlerToExecuteMs,
    });
  }
  if (phases.schemaModuleEvalMs !== null) {
    lines.push({
      label: "↳ Code load (fresh server)",
      ms: phases.schemaModuleEvalMs,
    });
  }
  if (phases.toSchemaMs !== null) {
    lines.push({
      label: "↳ Schema build (fresh server)",
      ms: phases.toSchemaMs,
    });
  }
  // The per-operation build time beats the request-wide mark in a batch.
  const setupMs = entry.setup?.contextBuildMs ?? phases.createContextMs;
  if (setupMs !== null) {
    lines.push({ label: "↳ Request setup", ms: setupMs });
  }
  return lines;
};

const Row = ({ label, ms }: PhaseLine) => (
  <div className="flex items-center justify-between gap-3 text-xs">
    <span className="truncate">{label}</span>
    <span className="shrink-0 tabular-nums">{formatMillis(ms)}</span>
  </div>
);

/**
 * the expanded debug-bar row's "Before the resolver" section:
 * where the server spent time before the operation's own work started (fresh
 * server code load, schema build, each request-setup step) and the Prisma
 * queries setup ran, which the row's Queries / DB wall numbers leave out.
 * Renders nothing for responses from a server that predates these fields.
 */
export const RequestSetupBreakdown = ({
  entry,
}: RequestSetupBreakdownProps) => {
  const phases = phaseLines(entry);
  const setup = entry.setup;
  const steps = setup ? Object.entries(setup.steps) : [];
  if (phases.length === 0 && !setup) return null;

  return (
    <div className="space-y-2" data-testid="query-stats-request-setup">
      <p className="text-xs font-medium text-muted-foreground">
        Before the resolver
        {entry.serverPhases?.isFirstRequestOnInstance
          ? " · first request on a fresh server"
          : ""}
      </p>
      <div className="space-y-1 rounded-md border bg-muted/30 p-2">
        {phases.map((line) => (
          <Row key={line.label} {...line} />
        ))}
      </div>

      {steps.length > 0 && (
        <div className="space-y-1 rounded-md border bg-muted/30 p-2">
          <p className="text-[11px] text-muted-foreground">
            Setup steps (indented steps are part of the one above)
          </p>
          {steps.map(([step, ms]) => (
            <Row key={step} label={setupStepLabel(step)} ms={ms} />
          ))}
        </div>
      )}

      {setup && (
        <div className="space-y-1 rounded-md border bg-muted/30 p-2">
          <p className="text-[11px] text-muted-foreground">
            Setup queries: {formatCount(setup.queryCount)} ·{" "}
            {formatMillis(setup.dbWallMs)} DB wall ·{" "}
            {formatMillis(setup.dbTotalMs)} summed
          </p>
          {setup.queries.map((query, index) => (
            <Row
              // biome-ignore lint/suspicious/noArrayIndexKey: a captured entry's query list is immutable and positional
              key={`${entry.id}-setup-${index}`}
              label={`${index + 1}. ${queryRecordName(query)}`}
              ms={query.durationMs}
            />
          ))}
        </div>
      )}
    </div>
  );
};
