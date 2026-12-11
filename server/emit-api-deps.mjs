import { build } from "esbuild"

// The Vercel function keeps the import specifier, so the shared modules have
// to exist as JavaScript next to their TypeScript sources during the build.
await build({
  entryPoints: [
    "shared/csv.ts",
    "shared/fixtures.ts",
    "shared/leaderboard.ts",
    "shared/match.ts",
    "shared/referee.ts",
    "server/vercel-node.ts",
  ],
  outdir: ".",
  outbase: ".",
  format: "esm",
  platform: "node",
  packages: "external",
  logLevel: "info",
})
