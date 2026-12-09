# Prisma Request Profiler for GraphQL Yoga and Apollo

`@brotskyllc/prisma-request-profiler` attributes Prisma queries and timings to individual GraphQL operations. Use the GraphQL Yoga plugin, Apollo Client link, and optional waterfall UI to find N+1 queries and slow resolvers.

[npm package](https://www.npmjs.com/package/@brotskyllc/prisma-request-profiler) · [License](./LICENSE)

<p>
  <a href="https://www.prlane.com/"><img src="https://www.prlane.com/brand/prlane/prlane-symbol-dark.png" alt="" height="24" align="absmiddle"> Proudly uses PRLane</a>
  &nbsp;·&nbsp;
  <a href="https://www.brotskydesigns.com/"><img src="https://www.brotskydesigns.com/apple-touch-icon.png" alt="" height="24" align="absmiddle"> By Brotsky, LLC</a>
</p>

See every Prisma query each GraphQL operation ran, how long each took and
which ones ran in parallel, right in the browser. Built for finding N+1
queries and slow resolvers in a Prisma + GraphQL Yoga + Apollo Client app.

```
Operation "OrgDashboard"   14 queries · 92 ms DB (61 ms wall) · 140 ms total
  1  User.findUnique        ▇▇                          6 ms
  2  Org.findUnique           ▇▇                        5 ms
  3  License.findMany           ▇▇▇▇▇▇▇▇▇▇             38 ms
  4  Employee.count             ▇▇▇▇                   12 ms   ← ran alongside #3
  ...
```

## Used by

<p>
  <a href="https://www.myguardforce.com/"><picture><source media="(prefers-color-scheme: dark)" srcset="https://www.myguardforce.com/myguardforce-logo-dark.svg"><img src="https://www.myguardforce.com/myguardforce-logo.png" alt="" height="24" align="absmiddle"></picture> MyGuardForce</a>
</p>

MyGuardForce uses the original request profiler to inspect GraphQL operations.

## How it works

1. **Collector** (`core`): an `AsyncLocalStorage` store holds one collector per
   request, so a shared Prisma client can still attribute queries to the
   request that ran them. Outside a request, recording is a no-op.
2. **Prisma extension** (`prisma`): times every model operation and every raw
   query (`$queryRaw`, `$executeRaw` and the unsafe variants), and wraps each
   in an OpenTelemetry client span when an SDK has registered a tracer.
3. **Yoga plugin** (`yoga`): gives each operation in a batched request its own
   child collector, totals it (count, summed DB time, wall-clock DB time with
   overlaps merged), and attaches the result to
   `extensions.debug.queryStats` when you allow it.
4. **Apollo link and store** (`apollo`): records each operation's lifecycle and
   merges the server stats into a small subscribable store.
5. **UI helpers** (`ui`): waterfall layout, a timeline chart (Recharts),
   severity thresholds, table filtering and "debug this with AI" prompt
   builders. Components use Tailwind class names with shadcn-style tokens
   (`bg-muted`, `text-muted-foreground`).

Optional extras: `pg` times connection checkouts from a `pg.Pool` (queueing
vs. new-connection cost), and `namedSql` labels raw SQL so it shows up as
`$raw (dashboardCounts)` instead of `$queryRaw`.

## Install

```sh
npm install @brotskyllc/prisma-request-profiler
```

Compiled ESM with type declarations. Entry points: `.` (collector), `/prisma`, `/pg`, `/yoga`, `/apollo` and `/ui` (React, marked `"use client"`). Peer dependencies are optional except `@prisma/client` and `graphql`; install the ones for the entry points you use.

## Use it

```ts
// prisma.ts
import { PrismaClient } from "@prisma/client";
import { createQueryStatsExtension } from "@brotskyllc/prisma-request-profiler/prisma";

export const prisma = new PrismaClient().$extends(createQueryStatsExtension());
```

```ts
// yoga.ts
import { createYoga } from "graphql-yoga";
import { createQueryStatsPlugin } from "@brotskyllc/prisma-request-profiler/yoga";

export const yoga = createYoga({
  schema,
  plugins: [
    createQueryStatsPlugin<MyContext>({
      // In production, only show stats to admins: they name your models.
      canExposeStats: (ctx) =>
        process.env.NODE_ENV !== "production" || Boolean(ctx?.user?.isAdmin),
      onOperationDone: (metrics) => logger.info(metrics, "GraphQL DB metrics"),
    }),
  ],
});
```

To also count the queries made while building the context, wrap the handler
in `runWithQueryStats(createQueryStatsCollector(Date.now()), handler)` and build
the context with `runContextSetupWithStats`.

```ts
// apollo.ts (browser)
import { ApolloLink } from "@apollo/client";
import { createQueryStatsLink, subscribeQueryStats, getQueryStatsSnapshot } from "@brotskyllc/prisma-request-profiler/apollo";

const link = ApolloLink.from([createQueryStatsLink(), httpLink].filter(Boolean));
// Render getQueryStatsSnapshot() with the ui helpers, e.g. <QueryWaterfall entry={entry} />.
```

## Ready-made panel

`QueryStatsPanel` renders the whole DB Queries view: a DB load timeline, a
searchable and sortable table of operations with filters for status, severity
and type, a per-query waterfall when you expand a row, and "Debug with AI"
buttons that copy an optimization prompt. Nothing is sent anywhere.

```tsx
import { QueryStatsPanel } from "@brotskyllc/prisma-request-profiler/ui";

<QueryStatsPanel onPromptCopied={() => toast("Prompt copied")} />
```

To add it to a dev toolbar, `@brotskyllc/prisma-request-profiler/panel`
exports `queryStatsPanel()`, which returns `{ id, title, render }`. It plugs
straight into `@brotskyllc/debug-bar` and is easy to wrap for other toolbars.

```tsx
import { queryStatsPanel } from "@brotskyllc/prisma-request-profiler/panel";

<DebugBar panels={[queryStatsPanel()]} canAccess={isAdmin} />
```

The panel shows an empty list when rendered on the server, so one visitor's
operations never end up in another visitor's HTML. The live feed fills in
after hydration. Options: `title`, `hideTimeline` (skips Recharts),
`hideDebugWithAi` and `onPromptCopied`.

If you use Tailwind, add the package to your content sources (for Tailwind 4,
`@source "../node_modules/@brotskyllc/prisma-request-profiler/dist";`).

## Soft-delete extensions

`prisma-extension-soft-delete` re-issues some operations (`findUnique` →
`findFirst`, `delete` → `update`) from inside the original call, which would
count one logical query twice. `patches/prisma-extension-soft-delete@2.0.1.patch`
makes that library stamp re-issued calls with a marker the extension
recognises, so each logical query records exactly once. Apply it with
`bun patch` or `patch-package` if you use that library; nothing else needs it.

## Prisma version

Requires Prisma 7. Uses `@prisma/client/extension` and
`@prisma/client/runtime/client`.

## Tests

```bash
bun install
bun test
bun run typecheck
```

## Frequently asked questions

### How are parallel queries counted?

The profiler reports both summed database time and elapsed database time with overlapping query windows merged. Use both values to distinguish database work from elapsed database time.

## License

MIT © Brotsky, LLC
