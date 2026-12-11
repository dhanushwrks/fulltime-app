import { supabase, supabasePublishableKey } from "./supabase"

export async function loadBoard(tournamentId?: number) {
  const query = tournamentId ? `?tournament=${tournamentId}` : ""
  const response = await fetch(`/api/board${query}`, {
    headers: { apikey: supabasePublishableKey },
  })
  const body = await response.json()
  if (!response.ok) throw new Error(body.message || "Could not load scores")
  return body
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
  const body = await response.json()
  if (!response.ok) throw new Error(body.message || "Could not save")
  return body
}
