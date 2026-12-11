import { withSupabase } from "@supabase/server"
import { parseRosterCsv, uniqueTeamNames } from "../shared/csv.js"
import { nextStage, openingFixtures } from "../shared/fixtures.js"
import { canEditExtra } from "../shared/match.js"
import { refereeAction } from "../shared/referee.js"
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
  assistId?: number | null
  csv?: string
  reason?: string
  location?: string
  startDate?: string
  fixtureType?: string
  homeTeamId?: number
  awayTeamId?: number
  stage?: string | null
  kickoffAt?: string | null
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
  if (/abandon_reason/i.test(message) && /does not exist|schema cache|could not find|check constraint|violates check/i.test(message)) {
    return "The database is missing the abandon reason. Run the latest SQL migration in the Supabase SQL editor."
  }
  if (/matches_status_known/i.test(message)) {
    return "This database cannot mark a match abandoned. Run the latest SQL migration in the Supabase SQL editor."
  }
  if (/match_events_kind_known|match_events_substitution_shape/i.test(message)) {
    return "The referee desk needs a database update. Run the latest SQL migrations in the Supabase SQL editor."
  }
  if (
    /player_count|sub_count|extra_minutes|paused_at|home_xi|away_xi|replacement_player_id|assist_player_id|start_date|location|fixture_type|stage|played_seconds|first_added|second_added|half_seconds|full_seconds|first_added_at|second_added_at|clock_seconds|second_started_at|kickoff_at/i.test(message) &&
    /does not exist|schema cache|could not find/i.test(message)
  ) {
    return "The database is missing a match-desk column. Run the latest SQL migrations in the Supabase SQL editor."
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

function knownFixtureType(value: unknown) {
  return value === "knockout" || value === "pools" || value === "round_robin" ? value : null
}

function knownStage(value: unknown) {
  if (value == null || value === "") return null
  if (value === "pool_a" || value === "pool_b" || value === "semi" || value === "final" || value === "knockout") return value
  return undefined
}

function knownInstant(value: unknown) {
  if (value == null || value === "") return null
  if (typeof value !== "string") return undefined
  const stamp = Date.parse(value)
  if (!Number.isFinite(stamp)) return undefined
  return new Date(stamp).toISOString()
}

function knownDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split("-").map(Number)
  const stamp = new Date(year, month - 1, day)
  if (stamp.getFullYear() !== year || stamp.getMonth() !== month - 1 || stamp.getDate() !== day) return null
  return value
}

type FixtureRow = {
  id: number
  status: string
  round: number
  stage?: string | null
  home_team_id: number
  away_team_id: number
}

async function insertSlots(
  supabase: Db,
  tournamentId: number,
  slots: Array<{ round: number; home: number; away: number; stage: string | null }>,
) {
  if (!slots.length) return { fixtures: [] as Array<{ id: number }> }
  const rows = slots.map((slot) => ({
    tournament_id: tournamentId,
    round: slot.round,
    home_team_id: slot.home,
    away_team_id: slot.away,
    status: "scheduled",
    ...(slot.stage ? { stage: slot.stage } : {}),
  }))
  const { data, error } = await supabase.from("matches").insert(rows).select("id")
  if (error && /stage/i.test(error.message) && slots.every((slot) => !slot.stage || slot.stage === "knockout")) {
    const plain = slots.map((slot) => ({
      tournament_id: tournamentId,
      round: slot.round,
      home_team_id: slot.home,
      away_team_id: slot.away,
      status: "scheduled",
    }))
    const retry = await supabase.from("matches").insert(plain).select("id")
    if (retry.error) return { error: retry.error.message }
    return { fixtures: (retry.data ?? []) as Array<{ id: number }> }
  }
  if (error) return { error: error.message }
  return { fixtures: (data ?? []) as Array<{ id: number }> }
}

async function syncFixtures(
  supabase: Db,
  tournamentId: number,
): Promise<{ error?: string; fixtures?: Array<{ id: number }> }> {
  const rich = await supabase
    .from("tournaments")
    .select("id,rounds,fixture_type")
    .eq("id", tournamentId)
    .maybeSingle()
  let tournament = rich.data as { id: number; rounds: number; fixture_type?: string } | null
  if (rich.error) {
    const missing = /fixture_type/i.test(rich.error.message)
    if (!missing) return { error: rich.error.message }
    const plain = await supabase.from("tournaments").select("id,rounds").eq("id", tournamentId).maybeSingle()
    if (plain.error) return { error: plain.error.message }
    tournament = plain.data ? { ...plain.data, fixture_type: "round_robin" } : null
  }
  if (!tournament) return { error: "Unknown tournament" }
  const fixtureType =
    tournament.fixture_type === "knockout" || tournament.fixture_type === "pools" ? tournament.fixture_type : "round_robin"

  const staged = await supabase
    .from("matches")
    .select("id,status,round,stage,home_team_id,away_team_id")
    .eq("tournament_id", tournamentId)
    .order("id")
  let existing = staged.data as FixtureRow[] | null
  if (staged.error) {
    const missingStage = /stage/i.test(staged.error.message)
    if (!missingStage) return { error: staged.error.message }
    if (fixtureType === "pools") {
      return { error: "Pool fixtures need a database update. Run the latest SQL migration in the Supabase SQL editor." }
    }
    const plain = await supabase
      .from("matches")
      .select("id,status,round,home_team_id,away_team_id")
      .eq("tournament_id", tournamentId)
      .order("id")
    if (plain.error) return { error: plain.error.message }
    existing = (plain.data ?? []) as FixtureRow[]
  }
  const matches = existing ?? []

  const opening =
    matches.length === 0 ||
    (matches.every((match) => match.status === "scheduled") &&
      !matches.some((match) => match.stage === "semi" || match.stage === "final") &&
      !(fixtureType === "knockout" && matches.some((match) => match.round > 1)))

  if (opening) {
    if (matches.length) {
      const { error: deleteError } = await supabase.from("matches").delete().eq("tournament_id", tournamentId).eq("status", "scheduled")
      if (deleteError) return { error: deleteError.message }
    }
    const { data: teams, error: teamError } = await supabase.from("teams").select("id").eq("tournament_id", tournamentId).order("id")
    if (teamError) return { error: teamError.message }
    const built = openingFixtures(
      fixtureType,
      (teams ?? []).map((team: { id: number }) => team.id),
      tournament.rounds,
    )
    if (built.error) return { error: built.error }
    return insertSlots(supabase, tournamentId, built.slots)
  }

  if (fixtureType === "round_robin") {
    return { error: "A match has already started, so the fixtures stay as they are" }
  }

  const ids = matches.map((match) => match.id)
  const { data: goals, error: goalError } = ids.length
    ? await supabase.from("match_events").select("match_id,team_id,kind").in("match_id", ids).eq("kind", "goal")
    : { data: [], error: null }
  if (goalError) return { error: goalError.message }
  const planned = matches.map((match) => {
    let homeGoals = 0
    let awayGoals = 0
    for (const goal of goals ?? []) {
      if (goal.match_id !== match.id) continue
      if (goal.team_id === match.home_team_id) homeGoals += 1
      if (goal.team_id === match.away_team_id) awayGoals += 1
    }
    return {
      id: match.id,
      status: match.status,
      round: match.round,
      stage: match.stage ?? null,
      home: match.home_team_id,
      away: match.away_team_id,
      homeGoals,
      awayGoals,
    }
  })
  const upcoming = nextStage(fixtureType, planned)
  if (upcoming.done) return { error: "This tournament has already played through to the final" }
  if (upcoming.error || !upcoming.slots) return { error: upcoming.error ?? "The next round is not ready" }
  return insertSlots(supabase, tournamentId, upcoming.slots)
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
    const location = cleanName(body.location, 80)
    const startDate = knownDate(body.startDate)
    const fixtureType = knownFixtureType(body.fixtureType ?? "round_robin")
    if (!name || halfMinutes == null || rounds == null || playerCount == null || subCount == null || !location || !startDate || !fixtureType) {
      return fail("Check the name, date, location, players, halves, and fixture type")
    }
    const { data, error } = await db
      .from("tournaments")
      .insert({
        name,
        half_minutes: halfMinutes,
        rounds: fixtureType === "knockout" ? 1 : rounds,
        player_count: playerCount,
        sub_count: subCount,
        location,
        start_date: startDate,
        fixture_type: fixtureType,
        created_by: ctx.userClaims?.id,
      })
      .select("id,name,half_minutes,rounds,player_count,sub_count,location,start_date,fixture_type")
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
    const location = body.location === undefined ? undefined : cleanName(body.location, 80)
    const startDate = body.startDate === undefined ? undefined : knownDate(body.startDate)
    const fixtureType = body.fixtureType === undefined ? undefined : knownFixtureType(body.fixtureType)
    if (tournamentId == null || halfMinutes == null || rounds == null || playerCount == null || subCount == null) {
      return fail("Check the halves, rounds, and team size")
    }
    if (body.location !== undefined && !location) return fail("Location is required")
    if (body.startDate !== undefined && !startDate) return fail("Start date is required")
    if (body.fixtureType !== undefined && !fixtureType) return fail("Choose round robin, pools, or knockout")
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
    const patch: Record<string, unknown> = {
      half_minutes: halfMinutes,
      player_count: playerCount,
      sub_count: subCount,
    }
    if (location) patch.location = location
    if (startDate) patch.start_date = startDate
    if (!locked) {
      patch.rounds = fixtureType === "knockout" ? 1 : rounds
      if (fixtureType) patch.fixture_type = fixtureType
    }
    const { error } = await db.from("tournaments").update(patch).eq("id", tournamentId)
    if (error) return fail(error.message)
    if (locked) return Response.json({ ok: true, locked: true })
    return Response.json({ ok: true })
  }

  if (body.action === "generateFixtures") {
    const tournamentId = whole(body.tournamentId, 1, 1_000_000_000)
    if (tournamentId == null) return fail("Unknown tournament")
    const { count, error: countError } = await db
      .from("teams")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", tournamentId)
    if (countError) return fail(countError.message)
    if ((count ?? 0) < 2) return fail("Add at least two teams before generating fixtures")
    const fixtures = await syncFixtures(db, tournamentId)
    if (fixtures.error) return fail(fixtures.error)
    return Response.json({ ok: true, fixtures: fixtures.fixtures ?? [] })
  }

  if (body.action === "createTeam") {
    const tournamentId = whole(body.tournamentId, 1, 1_000_000_000)
    const name = cleanName(body.name, 60)
    if (tournamentId == null || !name) return fail("Team name is required")
    const { data: namedTeams, error: namedError } = await db
      .from("teams")
      .select("name")
      .eq("tournament_id", tournamentId)
    if (namedError) return fail(namedError.message)
    if ((namedTeams ?? []).some((team: { name: string }) => team.name.toLowerCase() === name.toLowerCase())) {
      return fail("That team name is already in this tournament")
    }
    const { data, error } = await db
      .from("teams")
      .insert({ tournament_id: tournamentId, name })
      .select("id,name")
      .single()
    if (error) return fail(error.message)
    return Response.json({ team: data })
  }

  if (body.action === "updateTeam") {
    const teamId = whole(body.teamId, 1, 1_000_000_000)
    const name = cleanName(body.name, 60)
    if (teamId == null || !name) return fail("Team name is required")
    const { data: team, error } = await db
      .from("teams")
      .select("id,tournament_id,name")
      .eq("id", teamId)
      .maybeSingle()
    if (error) return fail(error.message)
    if (!team) return fail("Unknown team", 404)
    if (team.name.toLowerCase() !== name.toLowerCase()) {
      const { data: namedTeams, error: namedError } = await db
        .from("teams")
        .select("id,name")
        .eq("tournament_id", team.tournament_id)
      if (namedError) return fail(namedError.message)
      if ((namedTeams ?? []).some((row: { id: number; name: string }) => row.id !== teamId && row.name.toLowerCase() === name.toLowerCase())) {
        return fail("That team name is already in this tournament")
      }
    }
    const { error: updateError } = await db.from("teams").update({ name }).eq("id", teamId)
    if (updateError) return fail(updateError.message)
    return Response.json({ ok: true })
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
    return Response.json({ ok: true })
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

    const named = uniqueTeamNames(parsed.rows)
    if ("error" in named) return fail(named.error)

    const { data: teams, error: teamError } = await db
      .from("teams")
      .select("id,name")
      .eq("tournament_id", tournamentId)
    if (teamError) return fail(teamError.message)

    const clash = ((teams ?? []) as Array<{ name: string }>).find((team) =>
      named.names.some((name) => name.toLowerCase() === team.name.toLowerCase()),
    )
    if (clash) return fail(`${clash.name} is already in this tournament`)

    const grouped = new Map<string, typeof parsed.rows>()
    for (const row of parsed.rows) {
      const list = grouped.get(row.team) ?? []
      list.push(row)
      grouped.set(row.team, list)
    }

    for (const [name, rows] of grouped) {
      if (rows.length > tournament.player_count + tournament.sub_count) {
        return fail(rosterMessage(name, rows.length, tournament.player_count, tournament.sub_count))
      }
    }

    const created = new Map<string, number>()
    for (const name of grouped.keys()) {
      const { data, error } = await db
        .from("teams")
        .insert({ tournament_id: tournamentId, name })
        .select("id,name")
        .single()
      if (error) return fail(error.message)
      created.set(name, data.id)
    }

    const inserts = [...grouped.entries()].flatMap(([name, rows]) => {
      const teamId = created.get(name)
      if (teamId == null) return []
      return rows.map((row) => ({
        team_id: teamId,
        name: row.player,
        shirt_number: row.shirt,
      }))
    })
    const { error: insertError } = await db.from("players").insert(inserts)
    if (insertError) return fail(insertError.message)

    return Response.json({
      ok: true,
      teams: grouped.size,
      players: inserts.length,
    })
  }

  if (body.action === "createMatch") {
    const tournamentId = whole(body.tournamentId, 1, 1_000_000_000)
    const homeTeamId = whole(body.homeTeamId, 1, 1_000_000_000)
    const awayTeamId = whole(body.awayTeamId, 1, 1_000_000_000)
    const stage = knownStage(body.stage)
    const kickoff = knownInstant(body.kickoffAt)
    if (tournamentId == null || homeTeamId == null || awayTeamId == null) return fail("Pick both teams")
    if (homeTeamId === awayTeamId) return fail("A match needs two different teams")
    if (stage === undefined) return fail("Choose a pool or a knockout round")
    if (kickoff === undefined) return fail("Check the kickoff time")
    const { data: teams, error: teamError } = await db
      .from("teams")
      .select("id")
      .eq("tournament_id", tournamentId)
      .in("id", [homeTeamId, awayTeamId])
    if (teamError) return fail(teamError.message)
    if ((teams ?? []).length !== 2) return fail("Those teams are not in this tournament")
    const { data: latest, error: roundError } = await db
      .from("matches")
      .select("round")
      .eq("tournament_id", tournamentId)
      .order("round", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (roundError) return fail(roundError.message)
    const round = Math.max(1, (latest?.round ?? 0) + 1)
    const row: Record<string, unknown> = {
      tournament_id: tournamentId,
      round,
      home_team_id: homeTeamId,
      away_team_id: awayTeamId,
      status: "scheduled",
    }
    if (stage) row.stage = stage
    if (kickoff) row.kickoff_at = kickoff
    let lastError = "Could not create the match"
    for (;;) {
      const { data, error } = await db.from("matches").insert(row).select("id").single()
      if (!error) return Response.json({ match: data })
      lastError = error.message as string
      const missing = lastError.match(/Could not find the '([^']+)' column|column (?:[\w"]+\.)?"?([a-z_][a-z0-9_]*)"? does not exist/i)
      const column = missing?.[1] ?? missing?.[2]
      if (!column || !Object.prototype.hasOwnProperty.call(row, column) || column === "round" || column === "status") {
        return fail(lastError)
      }
      delete row[column]
    }
  }

  if (body.action === "cancelMatch") {
    const matchId = whole(body.matchId, 1, 1_000_000_000)
    if (matchId == null) return fail("Unknown match")
    const { data: match, error } = await db.from("matches").select("id,status").eq("id", matchId).maybeSingle()
    if (error) return fail(error.message)
    if (!match) return fail("Unknown match", 404)
    if (match.status !== "scheduled") return fail("Only a match that has not started can be cancelled")
    const { error: deleteError } = await db.from("matches").delete().eq("id", matchId)
    if (deleteError) return fail(deleteError.message)
    return Response.json({ ok: true })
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

  const refereed = await refereeAction(body, db, fail)
  if (refereed) return refereed

  return fail("Unknown action")
})

export default toNodeHandler(admin)
