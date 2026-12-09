import { defineConfig } from "tsup";

const shared = {
  format: ["esm" as const],
  dts: true,
  target: "es2022",
  sourcemap: true,
};

export default defineConfig([
  {
    ...shared,
    entry: {
      index: "src/index.ts",
      "prisma/index": "src/prisma/index.ts",
      "pg/index": "src/pg/index.ts",
      "yoga/index": "src/yoga/index.ts",
      "apollo/index": "src/apollo/index.ts",
    },
    splitting: true,
  },
  {
    // React components: keep them a client boundary for the Next.js App Router.
    ...shared,
    entry: { "ui/index": "src/ui/index.ts", "panel/index": "src/panel/index.ts" },
    banner: { js: '"use client";' },
    splitting: false,
  },
]);
