import { createServer } from "node:http"
import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { register } from "node:module"
import { resolve } from "node:path"
register(new URL("./ts-resolve.mjs", import.meta.url), import.meta.url)

function loadEnv(file) {
  try {
    const text = readFileSync(file, "utf8")
    for (const line of text.split("\n")) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith("#")) continue
      const eq = trimmed.indexOf("=")
      if (eq === -1) continue
      const key = trimmed.slice(0, eq).trim()
      const value = trimmed.slice(eq + 1).trim()
      if (!process.env[key]) process.env[key] = value
    }
  } catch {
    console.error(`Missing ${file}. Copy .env.example and fill in the public Supabase values.`)
    process.exit(1)
  }
}

loadEnv(resolve(process.cwd(), ".env.local"))

const { board } = await import("../api/board.ts")
const { admin } = await import("../api/admin.ts")
const routes = new Map([
  ["/api/board", board],
  ["/api/admin", admin],
])

const api = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1")
  const handler = routes.get(url.pathname)
  if (!handler) {
    res.writeHead(404, { "content-type": "application/json" })
    res.end(JSON.stringify({ message: "Not found" }))
    return
  }
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value)
    else if (Array.isArray(value)) headers.set(key, value.join(","))
  }
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const raw = Buffer.concat(chunks).toString("utf8")
  const response = await handler(
    new Request(`http://127.0.0.1${req.url}`, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : raw,
    }),
  )
  res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
  res.end(Buffer.from(await response.arrayBuffer()))
})

api.listen(8787, "127.0.0.1", () => {
  console.log("API http://127.0.0.1:8787")
  const vite = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", "5173", "--strictPort"], {
    stdio: "inherit",
    env: process.env,
  })
  vite.on("exit", (code) => process.exit(code ?? 0))
  process.on("SIGINT", () => {
    vite.kill("SIGINT")
    process.exit(0)
  })
})
