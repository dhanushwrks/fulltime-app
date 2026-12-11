import { withSupabase } from "@supabase/server"
import { roundRobin } from "../shared/fixtures.ts"
import { eventMinute, nextPhase, PLAYING_PHASES } from "../shared/match.ts"
import { toNodeHandler } from "../server/vercel-node.ts"

type Action = {
  action?: string
  name?: string
  halfMinutes?: number
  extraMinutes?: number
  rounds?: number
  tournamentId?: number
  teamId?: number
  playerId?: number
  matchId?: number
  shirtNumber?: number | null
  kind?: string
}

function adminRole(appMetadata: Record<string, unknown> | undefined) {
  return appMetadata?.role === "admin"
}

function cleanName(value: unknown, max: number) {
  if (typeof value !== "string") return null
  const name = value.trim().replace(/\s+/g, " ")
  if (name.length < 1 || name.length > max) return null
  return name
}

function whole(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value)) return null
  if (value < min || value > max) return null
  return value
}

async function syncFixtures(
  supabase: {
    from: (table: string) => any
  },
  tournamentId: number,
) {
  const { data: tournament, error } = await supabase
    .from("tournaments")
    .select("id,rounds")
    .eq("id", tournamentId)
    .maybeSingle()
  if (error) return { error: error.message }
  if (!tournament) return { error: "Unknown tournament" }

  const { data: existing, error: existingError } = await supabase
    .from("matches")
    .select("id,status")
    .eq("tournament_id", tournamentId)
  if (existingError) return { error: existingError.message }
  if ((existing ?? []).some((match: { status: string }) => match.status !== "scheduled")) {
    return { locked: true }
  }

  if ((existing ?? []).length) {
    const { error: deleteError } = await supabase
      .from("matches")
      .delete()
      .eq("tournament_id", tournamentId)
      .eq("status", "scheduled")
    if (deleteError) return { error: deleteError.message }
  }

  const { data: teams, error: teamError } = await supabase
    .from("teams")
    .select("id")
    .eq("tournament_id", tournamentId)
    .order("id")
  if (teamError) return { error: teamError.message }
  const slots = roundRobin(
    (teams ?? []).map((team: { id: number }) => team.id),
    tournament.rounds,
  )
  if (!slots.length) return { fixtures: [] }

  const { data: inserted, error: insertError } = await supabase
    .from("matches")
    .insert(
      slots.map((slot) => ({
        tournament_id: tournamentId,
        round: slot.round,
        home_team_id: slot.home,
        away_team_id: slot.away,
        status: "scheduled",
      })),
    )
    .select("id")
  if (insertError) return { error: insertError.message }
  return { fixtures: inserted ?? [] }
}

export const admin = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") {
    return Response.json({ message: "Method not allowed" }, { status: 405 })
  }
  if (!adminRole(ctx.userClaims?.appMetadata)) {
    return Response.json({ message: "Admin sign-in required" }, { status: 403 })
  }

  let body: Action
  try {
    body = (await req.json()) as Action
  } catch {
    return Response.json({ message: "Invalid request" }, { status: 400 })
  }

  const db = ctx.supabase
  const fail = (message: string, status = 400) => Response.json({ message }, { status })

  if (body.action === "createTournament") {
    const name = cleanName(body.name, 80)
    const halfMinutes = whole(body.halfMinutes ?? 45, 1, 45)
    const extraMinutes = whole(body.extraMinutes ?? 0, 0, 30)
    const rounds = whole(body.rounds ?? 1, 1, 8)
    if (!name || halfMinutes == null || extraMinutes == null || rounds == null) {
      return fail("Check the tournament name, halves, extra time, and rounds")
    }
    const { data, error } = await db
      .from("tournaments")
      .insert({
        name,
        half_minutes: halfMinutes,
        extra_minutes: extraMinutes,
        rounds,
        created_by: ctx.userClaims?.id,
      })
      .select("id,name,half_minutes,extra_minutes,rounds")
      .single()
    if (error) return fail(error.message)
    return Response.json({ tournament: data })
  }

  if (body.action === "updateTournament") {
    const tournamentId = whole(body.tournamentId, 1, 1_000_000_000)
    const halfMinutes = whole(body.halfMinutes, 1, 45)
    const extraMinutes = whole(body.extraMinutes, 0, 30)
    const rounds = whole(body.rounds, 1, 8)
    if (tournamentId == null || halfMinutes == null || extraMinutes == null || rounds == null) {
      return fail("Check the halves, extra time, and rounds")
    }
    const { data: existing, error: existingError } = await db
      .from("matches")
      .select("status")
      .eq("tournament_id", tournamentId)
    if (existingError) return fail(existingError.message)
    const locked = (existing ?? []).some((match: { status: string }) => match.status !== "scheduled")
    const { error } = await db
      .from("tournaments")
      .update({
        half_minutes: halfMinutes,
        extra_minutes: extraMinutes,
        ...(locked ? {} : { rounds }),
      })
      .eq("id", tournamentId)
    if (error) return fail(error.message)
    if (locked) return Response.json({ ok: true, locked: true })
    const fixtures = await syncFixtures(db, tournamentId)
    if (fixtures.error) return fail(fixtures.error)
    return Response.json({ ok: true, ...fixtures })
  }

  if (body.action === "createTeam") {
    const tournamentId = whole(body.tournamentId, 1, 1_000_000_000)
    const name = cleanName(body.name, 60)
    if (tournamentId == null || !name) return fail("Team name is required")
    const { data, error } = await db
      .from("teams")
      .insert({ tournament_id: tournamentId, name })
      .select("id,name")
      .single()
    if (error) return fail(error.message)
    const fixtures = await syncFixtures(db, tournamentId)
    if (fixtures.error) return fail(fixtures.error)
    return Response.json({ team: data, ...fixtures })
  }

  if (body.action === "deleteTeam") {
    const teamId = whole(body.teamId, 1, 1_000_000_000)
    if (teamId == null) return fail("Unknown team")
    const { data: team, error } = await db
      .from("teams")
      .select("id,tournament_id")
      .eq("id", teamId)
      .maybeSingle()
    if (error) return fail(error.message)
    if (!team) return fail("Unknown team", 404)
    const { error: deleteError } = await db.from("teams").delete().eq("id", teamId)
    if (deleteError) return fail(deleteError.message)
    const fixtures = await syncFixtures(db, team.tournament_id)
    if (fixtures.error) return fail(fixtures.error)
    return Response.json({ ok: true, ...fixtures })
  }

  if (body.action === "createPlayer") {
    const teamId = whole(body.teamId, 1, 1_000_000_000)
    const name = cleanName(body.name, 60)
    const shirt =
      body.shirtNumber == null || body.shirtNumber === ("" as unknown)
        ? null
        : whole(body.shirtNumber, 1, 99)
    if (teamId == null || !name) return fail("Player name is required")
    if (body.shirtNumber != null && shirt == null) return fail("Shirt number must be 1–99")
    const { data, error } = await db
      .from("players")
      .insert({ team_id: teamId, name, shirt_number: shirt })
      .select("id,name,shirt_number,team_id")
      .single()
    if (error) return fail(error.message)
    return Response.json({ player: data })
  }

  if (body.action === "deletePlayer") {
    const playerId = whole(body.playerId, 1, 1_000_000_000)
    if (playerId == null) return fail("Unknown player")
    const { error } = await db.from("players").delete().eq("id", playerId)
    if (error) return fail(error.message)
    return Response.json({ ok: true })
  }

  if (body.action === "whistle") {
    const matchId = whole(body.matchId, 1, 1_000_000_000)
    if (matchId == null) return fail("Unknown match")
    const { data: match, error } = await db
      .from("matches")
      .select("id,status,started_at,tournament_id,tournaments(extra_minutes)")
      .eq("id", matchId)
      .maybeSingle()
    if (error) return fail(error.message)
    if (!match) return fail("Unknown match", 404)
    const tournament = oneRecord(match.tournaments) as { extra_minutes: number } | null
    const extra = tournament?.extra_minutes ?? 0
    const status = nextPhase(match.status, extra)
    if (!status) return fail("This match is already over")
    const now = new Date().toISOString()
    const { error: updateError } = await db
      .from("matches")
      .update({
        status,
        started_at: match.started_at ?? now,
        phase_started_at: now,
      })
      .eq("id", matchId)
    if (updateError) return fail(updateError.message)
    return Response.json({ status })
  }

  if (body.action === "recordEvent") {
    const matchId = whole(body.matchId, 1, 1_000_000_000)
    const playerId = whole(body.playerId, 1, 1_000_000_000)
    const teamId = whole(body.teamId, 1, 1_000_000_000)
    if (matchId == null || playerId == null || teamId == null) return fail("Pick a player")
    if (body.kind !== "goal" && body.kind !== "yellow" && body.kind !== "red") {
      return fail("Unknown event")
    }
    const { data: match, error } = await db
      .from("matches")
      .select("id,status,phase_started_at,home_team_id,away_team_id,tournament_id,tournaments(half_minutes,extra_minutes)")
      .eq("id", matchId)
      .maybeSingle()
    if (error) return fail(error.message)
    if (!match) return fail("Unknown match", 404)
    if (!PLAYING_PHASES.has(match.status)) return fail("The whistle has this match stopped")
    if (teamId !== match.home_team_id && teamId !== match.away_team_id) {
      return fail("That team is not in this match")
    }
    const { data: player, error: playerError } = await db
      .from("players")
      .select("id,team_id")
      .eq("id", playerId)
      .maybeSingle()
    if (playerError) return fail(playerError.message)
    if (!player || player.team_id !== teamId) return fail("That player is not on this team")
    const tournament = oneRecord(match.tournaments) as {
      half_minutes: number
      extra_minutes: number
    } | null
    const minute = eventMinute(
      match.status,
      match.phase_started_at,
      tournament?.half_minutes ?? 45,
      tournament?.extra_minutes ?? 0,
    )
    const { data, error: insertError } = await db
      .from("match_events")
      .insert({
        match_id: matchId,
        player_id: playerId,
        team_id: teamId,
        kind: body.kind,
        minute,
      })
      .select("id,kind,minute")
      .single()
    if (insertError) return fail(insertError.message)
    return Response.json({ event: data })
  }

  if (body.action === "undoEvent") {
    const matchId = whole(body.matchId, 1, 1_000_000_000)
    if (matchId == null) return fail("Unknown match")
    const { data: latest, error } = await db
      .from("match_events")
      .select("id")
      .eq("match_id", matchId)
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error) return fail(error.message)
    if (!latest) return fail("Nothing to undo")
    const { error: deleteError } = await db.from("match_events").delete().eq("id", latest.id)
    if (deleteError) return fail(deleteError.message)
    return Response.json({ ok: true })
  }

  return fail("Unknown action")
})

function oneRecord(value: unknown) {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

export default toNodeHandler(admin)
