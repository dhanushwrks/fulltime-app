import { withSupabase } from "@supabase/server"
import { parseRosterCsv } from "../shared/csv.js"
import { roundRobin } from "../shared/fixtures.js"
import { canEditExtra, eventMinute, nextPhase, PLAYING_PHASES } from "../shared/match.js"
import { toNodeHandler } from "../server/vercel-node.js"

type Action = {
  action?: string
  name?: string
  halfMinutes?: number
  extraMinutes?: number
  rounds?: number
  playerCount?: number
  subCount?: number
  tournamentId?: number
  teamId?: number
  playerId?: number
  matchId?: number
  shirtNumber?: number | null
  kind?: string
  csv?: string
}

type Db = {
  from: (table: string) => any
}

function adminRole(appMetadata: Record<string, unknown> | undefined) {
  return appMetadata?.role === "admin"
}

function explain(message: string) {
  if (/players_shirt_unique/i.test(message)) return "That shirt number is already used on this team"
  if (/teams_name_unique/i.test(message)) return "That team name is already in this tournament"
  if (
    /player_count|sub_count|extra_minutes/i.test(message) &&
    /does not exist|schema cache|could not find/i.test(message)
  ) {
    return "The database is missing match extra time or team size. Run the latest SQL migration in the Supabase SQL editor."
  }
  return message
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

function oneRecord(value: unknown) {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function rosterMessage(name: string, count: number, playerCount: number, subCount: number) {
  const limit = playerCount + subCount
  return `${name} would have ${count} players. The roster limit is ${limit} (${playerCount} starting + ${subCount} subs).`
}

async function syncFixtures(
  supabase: Db,
  tournamentId: number,
): Promise<{ error?: string; locked?: boolean; fixtures?: Array<{ id: number }> }> {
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

async function rosterRoom(db: Db, teamId: number, adding: number) {
  const { data: team, error } = await db
    .from("teams")
    .select("id,name,tournaments(player_count,sub_count)")
    .eq("id", teamId)
    .maybeSingle()
  if (error) return { error: error.message }
  if (!team) return { error: "Unknown team" }
  const tournament = oneRecord(team.tournaments) as {
    player_count: number | null
    sub_count: number | null
  } | null
  if (tournament?.player_count == null || tournament.sub_count == null) {
    return { error: "Roster size is missing. Run the team-size migration in the Supabase SQL editor." }
  }
  const { count, error: countError } = await db
    .from("players")
    .select("id", { count: "exact", head: true })
    .eq("team_id", teamId)
  if (countError) return { error: countError.message }
  const next = (count ?? 0) + adding
  if (next > tournament.player_count + tournament.sub_count) {
    return { error: rosterMessage(team.name, next, tournament.player_count, tournament.sub_count) }
  }
  return { ok: true }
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
  const fail = (message: string, status = 400) => Response.json({ message: explain(message) }, { status })

  if (body.action === "createTournament") {
    const name = cleanName(body.name, 80)
    const halfMinutes = whole(body.halfMinutes ?? 45, 1, 45)
    const rounds = whole(body.rounds ?? 1, 1, 8)
    const playerCount = whole(body.playerCount ?? 11, 1, 11)
    const subCount = whole(body.subCount ?? 7, 0, 12)
    if (!name || halfMinutes == null || rounds == null || playerCount == null || subCount == null) {
      return fail("Check the tournament name, halves, rounds, and team size")
    }
    const { data, error } = await db
      .from("tournaments")
      .insert({
        name,
        half_minutes: halfMinutes,
        rounds,
        player_count: playerCount,
        sub_count: subCount,
        created_by: ctx.userClaims?.id,
      })
      .select("id,name,half_minutes,rounds,player_count,sub_count")
      .single()
    if (error) return fail(error.message)
    return Response.json({ tournament: data })
  }

  if (body.action === "updateTournament") {
    const tournamentId = whole(body.tournamentId, 1, 1_000_000_000)
    const halfMinutes = whole(body.halfMinutes, 1, 45)
    const rounds = whole(body.rounds, 1, 8)
    const playerCount = whole(body.playerCount, 1, 11)
    const subCount = whole(body.subCount, 0, 12)
    if (tournamentId == null || halfMinutes == null || rounds == null || playerCount == null || subCount == null) {
      return fail("Check the halves, rounds, and team size")
    }
    const { data: roster, error: rosterError } = await db
      .from("teams")
      .select("id,name,players(id)")
      .eq("tournament_id", tournamentId)
    if (rosterError) return fail(rosterError.message)
    const limit = playerCount + subCount
    for (const team of roster ?? []) {
      const count = Array.isArray(team.players) ? team.players.length : 0
      if (count > limit) {
        return fail(
          `${team.name} already has ${count} players. The roster limit would be ${limit} (${playerCount} starting + ${subCount} subs).`,
        )
      }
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
        player_count: playerCount,
        sub_count: subCount,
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
  const room = await rosterRoom(db, teamId, 1)
  if ("error" in room) return fail(room.error)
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

  if (body.action === "updatePlayer") {
    const playerId = whole(body.playerId, 1, 1_000_000_000)
    const name = cleanName(body.name, 60)
    const shirt =
      body.shirtNumber == null || body.shirtNumber === ("" as unknown)
        ? null
        : whole(body.shirtNumber, 1, 99)
    if (playerId == null || !name) return fail("Player name is required")
    if (body.shirtNumber != null && shirt == null) return fail("Shirt number must be 1–99")
    const { data, error } = await db
      .from("players")
      .update({ name, shirt_number: shirt })
      .eq("id", playerId)
      .select("id,name,shirt_number,team_id")
      .single()
    if (error) return fail(error.message)
    return Response.json({ player: data })
  }

  if (body.action === "importTeams") {
    const tournamentId = whole(body.tournamentId, 1, 1_000_000_000)
    if (tournamentId == null || typeof body.csv !== "string") return fail("Choose a CSV file")
    if (body.csv.length > 500_000) return fail("That CSV is too large")
    const parsed = parseRosterCsv(body.csv)
    if ("error" in parsed) return fail(parsed.error)

    const { data: tournament, error: tournamentError } = await db
      .from("tournaments")
      .select("id,player_count,sub_count")
      .eq("id", tournamentId)
      .maybeSingle()
    if (tournamentError) return fail(tournamentError.message)
    if (!tournament) return fail("Unknown tournament", 404)
    if (tournament.player_count == null || tournament.sub_count == null) {
      return fail("Roster size is missing. Run the team-size migration in the Supabase SQL editor.")
    }

    const { data: teams, error: teamError } = await db
      .from("teams")
      .select("id,name,players(id,shirt_number)")
      .eq("tournament_id", tournamentId)
    if (teamError) return fail(teamError.message)

    type Existing = {
      id: number
      name: string
      players: Array<{ id: number; shirt_number: number | null }>
    }
    const existing = new Map<string, Existing>()
    for (const team of (teams ?? []) as Existing[]) existing.set(team.name, team)

    const grouped = new Map<string, typeof parsed.rows>()
    for (const row of parsed.rows) {
      const list = grouped.get(row.team) ?? []
      list.push(row)
      grouped.set(row.team, list)
    }

    for (const [name, rows] of grouped) {
      const team = existing.get(name)
      const current = team?.players.length ?? 0
      if (current + rows.length > tournament.player_count + tournament.sub_count) {
        return fail(rosterMessage(name, current + rows.length, tournament.player_count, tournament.sub_count))
      }
      if (!team) continue
      const shirts = new Set(
        team.players.flatMap((player) => (player.shirt_number == null ? [] : [player.shirt_number])),
      )
      for (const row of rows) {
        if (row.shirt != null && shirts.has(row.shirt)) {
          return fail(`${name} already has shirt ${row.shirt}`)
        }
      }
    }

    let created = 0
    for (const name of grouped.keys()) {
      if (existing.has(name)) continue
      const { data, error } = await db
        .from("teams")
        .insert({ tournament_id: tournamentId, name })
        .select("id,name")
        .single()
      if (error) return fail(error.message)
      existing.set(name, { id: data.id, name: data.name, players: [] })
      created += 1
    }

    const inserts = [...grouped.entries()].flatMap(([name, rows]) => {
      const team = existing.get(name)
      if (!team) return []
      return rows.map((row) => ({
        team_id: team.id,
        name: row.player,
        shirt_number: row.shirt,
      }))
    })
    const { error: insertError } = await db.from("players").insert(inserts)
    if (insertError) return fail(insertError.message)

    const fixtures = created > 0 ? await syncFixtures(db, tournamentId) : {}
    if (fixtures.error) return fail(fixtures.error)
    return Response.json({
      ok: true,
      teams: grouped.size,
      players: inserts.length,
      ...fixtures,
    })
  }

  if (body.action === "setMatchExtra") {
    const matchId = whole(body.matchId, 1, 1_000_000_000)
    const extraMinutes = whole(body.extraMinutes, 0, 30)
    if (matchId == null || extraMinutes == null) return fail("Extra time must be 0–30 minutes")
    const { data: match, error } = await db
      .from("matches")
      .select("id,status")
      .eq("id", matchId)
      .maybeSingle()
    if (error) return fail(error.message)
    if (!match) return fail("Unknown match", 404)
    if (!canEditExtra(match.status)) return fail("Extra time can only be changed before it starts")
    const { error: updateError } = await db
      .from("matches")
      .update({ extra_minutes: extraMinutes })
      .eq("id", matchId)
    if (updateError) return fail(updateError.message)
    return Response.json({ extraMinutes })
  }

  if (body.action === "whistle") {
    const matchId = whole(body.matchId, 1, 1_000_000_000)
    if (matchId == null) return fail("Unknown match")
    const { data: match, error } = await db
      .from("matches")
      .select("id,status,started_at,extra_minutes")
      .eq("id", matchId)
      .maybeSingle()
    if (error) return fail(error.message)
    if (!match) return fail("Unknown match", 404)
    if (match.extra_minutes == null) {
      return fail("Extra time is missing on this match. Run the latest SQL migration in the Supabase SQL editor.")
    }
    const status = nextPhase(match.status, match.extra_minutes)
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
      .select("id,status,phase_started_at,home_team_id,away_team_id,extra_minutes,tournaments(half_minutes)")
      .eq("id", matchId)
      .maybeSingle()
    if (error) return fail(error.message)
    if (!match) return fail("Unknown match", 404)
    if (!PLAYING_PHASES.has(match.status)) return fail("The whistle has this match stopped")
    if (teamId !== match.home_team_id && teamId !== match.away_team_id) {
      return fail("That team is not in this match")
    }
    if (match.extra_minutes == null) {
      return fail("Extra time is missing on this match. Run the latest SQL migration in the Supabase SQL editor.")
    }
    const { data: player, error: playerError } = await db
      .from("players")
      .select("id,team_id")
      .eq("id", playerId)
      .maybeSingle()
    if (playerError) return fail(playerError.message)
    if (!player || player.team_id !== teamId) return fail("That player is not on this team")
    const tournament = oneRecord(match.tournaments) as { half_minutes: number } | null
    const minute = eventMinute(
      match.status,
      match.phase_started_at,
      tournament?.half_minutes ?? 45,
      match.extra_minutes,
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

export default toNodeHandler(admin)
