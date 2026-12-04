import { describe, expect, test } from "bun:test";

import {
  buildOperationDebugPrompt,
  buildQueryDebugPrompt,
} from "../src/ui/buildDebugPrompt";
import type { QueryStatsEntry } from "../src/apollo/queryStatsStore";

const entry: QueryStatsEntry = {
  id: 1,
  operationName: "ListRemoteSites",
  operationType: "QUERY",
  status: "success",
  requestTotalMs: 8021,
  prismaQueryCount: 3,
  dbTotalMs: 1500,
  dbWallMs: 700,
  queries: [
    { model: "RemoteSite", action: "findMany", durationMs: 1200 },
    { model: "Organization", action: "findUnique", durationMs: 200 },
    { model: null, action: "$queryRaw", durationMs: 100 },
  ],
  variables: { orgId: "org_123", limit: 50 },
  at: 1_750_000_000_000,
};

describe("buildOperationDebugPrompt", () => {
  test("includes operation context, per-model breakdown, and the query list", () => {
    const prompt = buildOperationDebugPrompt({ entry, request: "" });

    expect(prompt).toContain('query "ListRemoteSites"');
    expect(prompt).toContain("- Prisma queries: 3");
    expect(prompt).toContain("- DB wall time: 700 ms");
    expect(prompt).toContain("- Summed DB work: 1.50 s");
    expect(prompt).toContain("- Total request time: 8.02 s");
    expect(prompt).toContain("- RemoteSite: 1 queries, 1.20 s total");
    expect(prompt).toContain("- $raw: 1 queries, 100 ms total");
    expect(prompt).toContain("1. RemoteSite.findMany — 1.20 s");
    expect(prompt).toContain("3. $raw.$queryRaw — 100 ms");
    expect(prompt).toContain(
      "What I want: <describe your goal, or leave as-is>"
    );
    expect(prompt).toContain('"orgId": "org_123"');
    expect(prompt).toContain('"limit": 50');
  });

  test("notes when there are no variables", () => {
    const prompt = buildOperationDebugPrompt({
      entry: { ...entry, variables: {} },
      request: "",
    });
    expect(prompt).toContain("Variables: (none)");
  });

  test("weaves the user's request into the prompt", () => {
    const prompt = buildOperationDebugPrompt({
      entry,
      request: "reduce load time under 1s",
    });
    expect(prompt).toContain("What I want: reduce load time under 1s");
  });
});

describe("buildQueryDebugPrompt", () => {
  test("describes the single query with parent operation context", () => {
    const prompt = buildQueryDebugPrompt({
      entry,
      query: entry.queries[0],
      position: 1,
      request: "",
    });

    expect(prompt).toContain('query "ListRemoteSites"');
    expect(prompt).toContain("- Query #1 of 3: RemoteSite.findMany");
    expect(prompt).toContain("- Duration: 1.20 s");
    expect(prompt).toContain("Same model+action appears 1x");
    expect(prompt).toContain(
      "- Parent operation totals: 3 queries, 700 ms DB wall time, 1.50 s summed DB work, 8.02 s request time"
    );
    expect(prompt).toContain('"orgId": "org_123"');
  });
});

describe("raw SQL labels in the prompts", () => {
  const labelled: QueryStatsEntry = {
    ...entry,
    prismaQueryCount: 3,
    queries: [
      {
        model: null,
        action: "$queryRaw",
        label: "SELECT License, Employee",
        durationMs: 300,
      },
      {
        model: null,
        action: "$executeRaw",
        label: "SELECT set_config",
        durationMs: 2,
      },
      { model: null, action: "$queryRaw", durationMs: 5 },
    ],
  };

  test("the query list and per-model breakdown name each raw query", () => {
    const prompt = buildOperationDebugPrompt({ entry: labelled, request: "" });

    expect(prompt).toContain(
      "1. $raw.$queryRaw (SELECT License, Employee) — 300 ms"
    );
    expect(prompt).toContain("2. $raw.$executeRaw (SELECT set_config) — 2 ms");
    expect(prompt).toContain("3. $raw.$queryRaw — 5 ms");
    expect(prompt).toContain(
      "- $raw (SELECT License, Employee): 1 queries, 300 ms total"
    );
    expect(prompt).toContain("- $raw: 1 queries, 5 ms total");
  });

  test("differently labelled raw queries are not counted as repeats", () => {
    const prompt = buildQueryDebugPrompt({
      entry: labelled,
      query: labelled.queries[0],
      position: 1,
      request: "",
    });

    expect(prompt).toContain(
      "- Query #1 of 3: $raw.$queryRaw (SELECT License, Employee)"
    );
    expect(prompt).toContain(
      "- Same model+action+label appears 1x in this operation"
    );
  });
});
