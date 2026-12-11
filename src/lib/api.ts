import { supabase, supabasePublishableKey } from "./supabase"

async function readJson(response: Response, fallback: string): Promise<any> {
  const text = await response.text()
  let body: any = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      throw new Error(text.trim() || fallback)
    }
  }
  if (!response.ok) {
    const message =
      body && typeof body === "object" && typeof body.message === "string" ? body.message.trim() : ""
    throw new Error(message || text.trim() || fallback)
  }
  return body ?? {}
}

export async function loadBoard(tournamentId?: number, matchId?: number) {
  const params = new URLSearchParams()
  if (tournamentId) params.set("tournament", String(tournamentId))
  if (matchId) params.set("match", String(matchId))
  const query = params.size ? `?${params}` : ""
  const response = await fetch(`/api/board${query}`, {
    headers: { apikey: supabasePublishableKey },
  })
  return readJson(response, "Could not load scores")
}

export async function adminCall(payload: Record<string, unknown>) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error("Sign in as an admin")
  const response = await fetch("/api/admin", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  })
  return readJson(response, "Could not save")
}
