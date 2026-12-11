import { build } from "esbuild"
import { rm } from "node:fs/promises"

// Vercel compiles api/*.ts but leaves the `.ts` import specifiers in the
// emitted JavaScript, so the function crashes looking for shared/*.ts.
// Bundle the handlers into plain JavaScript and, on Vercel only, replace
// the TypeScript entries so the platform serves the bundle.
const onVercel = process.env.VERCEL === "1"

await build({
  entryPoints: ["api/board.ts", "api/admin.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outdir: onVercel ? "api" : "/tmp/fulltime-api-bundle",
  outbase: "api",
  packages: "external",
  logLevel: "info",
})

if (onVercel) {
  await rm("api/board.ts")
  await rm("api/admin.ts")
}
