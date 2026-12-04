import { describe, expect, test } from "bun:test";
import { buildOperationDebugPrompt } from "../src/ui/buildDebugPrompt";
import { buildSetupPromptLines } from "../src/ui/buildSetupPromptLines";
import type { QueryStatsEntry } from "../src/apollo/queryStatsStore";
import { registerSetupStepLabels } from "../src/ui/setupStepLabels";

registerSetupStepLabels({
  actorUser: "Find the signed-in user (total)",
  actorResolve: "↳ Look up the user (cache, then database on a miss)",
  actorCacheRead: "↳ ↳ User cache read (Redis)",
});

const entry: QueryStatsEntry = {
  id: 1,
  operationName: "OrgInboxUnreadCount",
  operationType: "QUERY",
  status: "success",
  requestTotalMs: 294,
  prismaQueryCount: 1,
  dbTotalMs: 3,
  dbWallMs: 3,
  queries: [{ model: null, action: "$queryRaw", durationMs: 3 }],
  variables: {},
  at: 1_750_000_000_000,
};

const withSetup: QueryStatsEntry = {
  ...entry,
  setup: {
    contextBuildMs: 185,
    steps: { actorUser: 180, actorCacheRead: 72, actorResolve: 100 },
    queryCount: 2,
    dbTotalMs: 30,
    dbWallMs: 28,
    queries: [
      { model: "User", action: "findUnique", durationMs: 20 },
      { model: "ImpersonationSession", action: "findFirst", durationMs: 10 },
    ],
  },
  serverPhases: {
    isFirstRequestOnInstance: false,
    handlerToExecuteMs: 200,
    schemaModuleEvalMs: null,
    toSchemaMs: null,
    createContextMs: 190,
    contextToExecuteMs: 1,
  },
};

describe("buildSetupPromptLines", () => {
  test("adds nothing for an older server", () => {
    expect(buildSetupPromptLines(entry)).toEqual([]);
  });

  test("lists setup phases, steps and queries", () => {
    const text = buildSetupPromptLines(withSetup).join("\n");
    expect(text).toContain("- Total wait before the first resolver: 200 ms");
    expect(text).toContain("- Request setup (createContext): 185 ms");
    expect(text).toContain("- ↳ ↳ User cache read (Redis): 72 ms");
    expect(text).toContain("Request setup Prisma queries: 2");
    expect(text).toContain("2. ImpersonationSession.findFirst — 10 ms");
    expect(text).not.toContain("Code load");
  });

  test("flags a fresh server's start-up time", () => {
    const text = buildSetupPromptLines({
      ...withSetup,
      serverPhases: {
        ...(withSetup.serverPhases as NonNullable<
          QueryStatsEntry["serverPhases"]
        >),
        isFirstRequestOnInstance: true,
        schemaModuleEvalMs: 5257,
        toSchemaMs: 3874,
      },
    }).join("\n");
    expect(text).toContain("first request on a freshly started server");
    expect(text).toContain("- Code load: 5.26 s");
  });

  test("the operation prompt carries the setup section", () => {
    const prompt = buildOperationDebugPrompt({ entry: withSetup, request: "" });
    expect(prompt).toContain("Before the resolver ran");
    expect(prompt).toContain("before-the-resolver breakdown");
    const plain = buildOperationDebugPrompt({ entry, request: "" });
    expect(plain).not.toContain("Before the resolver ran");
  });
});
