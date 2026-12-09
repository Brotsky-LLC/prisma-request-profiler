import { afterEach, describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  beginQueryStats,
  clearQueryStats,
  type QueryStatsEntry,
  resolveQueryStats,
} from "../src/apollo/queryStatsStore";
import { queryStatsPanel } from "../src/panel";
import { formatAgo } from "../src/ui/formatAgo";
import { MetricPill } from "../src/ui/MetricPill";
import { QueryStatsTable } from "../src/ui/QueryStatsTable";

const entry = (overrides: Partial<QueryStatsEntry>): QueryStatsEntry => ({
  id: 1,
  operationName: "ListThings",
  operationType: "query",
  status: "success",
  requestTotalMs: 120,
  prismaQueryCount: 42,
  dbTotalMs: 300,
  dbWallMs: 1200,
  queries: [],
  variables: {},
  at: 1_000_000,
  ...overrides,
});

afterEach(() => clearQueryStats());

describe("formatAgo", () => {
  test("rounds into seconds, minutes and hours", () => {
    expect(formatAgo(1000, 2000)).toBe("just now");
    expect(formatAgo(0, 42_000)).toBe("42s ago");
    expect(formatAgo(0, 3 * 60_000)).toBe("3m ago");
    expect(formatAgo(0, 2 * 3_600_000)).toBe("2h ago");
    expect(formatAgo(5000, 0)).toBe("just now");
  });
});

describe("MetricPill", () => {
  test("renders the label with its tone and explanation", () => {
    const html = renderToStaticMarkup(<MetricPill label="42 q" tone="critical" explanation="Too many" />);
    expect(html).toContain("42 q");
    expect(html).toContain('data-tone="critical"');
    expect(html).toContain('title="Too many"');
  });
});

describe("QueryStatsTable", () => {
  test("shows the empty message when nothing is captured", () => {
    const html = renderToStaticMarkup(<QueryStatsTable entries={[]} now={0} />);
    expect(html).toContain("No operations captured yet.");
  });

  test("renders a row with severity-coloured metrics", () => {
    const html = renderToStaticMarkup(<QueryStatsTable entries={[entry({})]} now={1_030_000} />);
    expect(html).toContain("ListThings");
    expect(html).toContain("42 q");
    expect(html).toContain('data-tone="critical"');
    expect(html).toContain("30s ago");
    expect(html).toContain("Debug with AI");
  });

  test("hides metrics for failed operations and can hide the AI button", () => {
    const html = renderToStaticMarkup(
      <QueryStatsTable entries={[entry({ status: "error", errorMessage: "boom" })]} now={0} hideDebugWithAi />
    );
    expect(html).toContain("Failed");
    expect(html).not.toContain("42 q");
    expect(html).not.toContain("Debug with AI");
  });
});

describe("queryStatsPanel", () => {
  test("describes a DB Queries panel with defaults", () => {
    const panel = queryStatsPanel();
    expect(panel.id).toBe("db-queries");
    expect(panel.title).toBe("DB Queries");
  });

  test("renders nothing captured on the server, even when the store has entries", () => {
    // Server renders use an empty snapshot so one visitor's operations never
    // leak into another's HTML; the live feed fills in after hydration.
    const id = beginQueryStats({ operationName: "OrgDashboard", operationType: "query", variables: {} });
    resolveQueryStats(id, { status: "success", requestTotalMs: 10, prismaQueryCount: 2, dbTotalMs: 4, dbWallMs: 3, queries: [] });
    const html = renderToStaticMarkup(<>{queryStatsPanel({ hideTimeline: true }).render()}</>);
    expect(html).toContain("No operations captured yet.");
    expect(html).not.toContain("OrgDashboard");
  });
});
