import type { IncomingMessage, ServerResponse } from "node:http"

type FetchHandler = (request: Request) => Promise<Response> | Response

function headerValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value.join(",")
  return value
}

export function toNodeHandler(handler: FetchHandler) {
  return async function nodeHandler(req: IncomingMessage, res: ServerResponse) {
    const host = headerValue(req.headers["x-forwarded-host"]) || headerValue(req.headers.host) || "localhost"
    const proto = headerValue(req.headers["x-forwarded-proto"]) || "http"
    const url = `${proto}://${host}${req.url || "/"}`
    const headers = new Headers()
    for (const [key, value] of Object.entries(req.headers)) {
      const next = headerValue(value)
      if (next) headers.set(key, next)
    }

    let body: string | undefined
    if (req.method !== "GET" && req.method !== "HEAD") {
      const parsed = (req as IncomingMessage & { body?: unknown }).body
      if (typeof parsed === "string") body = parsed
      else if (parsed && typeof parsed === "object") body = JSON.stringify(parsed)
      else body = await readRaw(req)
    }

    const response = await handler(new Request(url, { method: req.method, headers, body }))
    res.statusCode = response.status
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() === "transfer-encoding") return
      res.setHeader(key, value)
    })
    const bytes = Buffer.from(await response.arrayBuffer())
    res.end(bytes)
  }
}

function readRaw(req: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)))
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}
