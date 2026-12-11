import {
  clockSeconds,
  eventMinute,
  nextPhase,
  phaseElapsedSeconds,
  PLAYING_PHASES,
  recordedSeconds,
  refuseCard,
  refuseSub,
  squadSize,
  startingIds,
  storedCardKind,
  type DeskEvent,
} from "./match.js"

type Db = {
  from: (table: string) => any
}

type Body = {
  action?: string
  matchId?: number
  teamId?: number
  playerId?: number
  replacementId?: number
  minute?: number
  minutes?: number
  seconds?: number
  playerIds?: number[]
  kind?: string
  reason?: string
  assistId?: number | null
}

const ACTIONS = new Set(["whistle", "pause", "resume", "abandon", "setLineup", "recordEvent", "substitute", "addTime"])

export async function refereeAction(
  body: Body,
  db: Db,
  fail: (message: string, status?: number) => Response,
) {
  if (!body.action || !ACTIONS.has(body.action)) return null
  if (body.action === "whistle") return whistle(body, db, fail)
  if (body.action === "pause") return pause(body, db, fail)
  if (body.action === "resume") return resume(body, db, fail)
  if (body.action === "abandon") return abandon(body, db, fail)
  if (body.action === "setLineup") return setLineup(body, db, fail)
  if (body.action === "recordEvent") return recordEvent(body, db, fail)
  if (body.action === "addTime") return addTime(body, db, fail)
  return substitute(body, db, fail)
}

function bad(desk: { error?: string | null }, fail: (message: string, status?: number) => Response) {
  const message = desk.error || "Could not load the match"
  return fail(message, message === "Unknown match" ? 404 : 400)
}

async function whistle(body: Body, db: Db, fail: (message: string, status?: number) => Response) {
  const matchId = whole(body.matchId, 1, 1_000_000_000)
  if (matchId == null) return fail("Unknown match")
  const desk = await loadClock(db, matchId)
  if ("error" in desk) return bad(desk, fail)
  const { match, tournament } = desk
  const loaded = match.status === "scheduled" ? await loadPlayers(db, match) : []
  if ("error" in loaded) return fail(loaded.error)
  const players = loaded
  if (match.status === "abandoned") return fail("This match is abandoned")
  if (match.status === "finished") return fail("This match is already over")
  const status = nextPhase(match.status)
  if (!status) return fail("This match is already over")
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = {
    status,
    started_at: match.started_at ?? now,
    paused_at: null,
  }
  if (match.status !== "second_half") patch.phase_started_at = now
  if (match.status === "first_half") {
    const elapsed = phaseElapsedSeconds(match.phase_started_at, match.paused_at ?? null, Date.now())
    patch.played_seconds = elapsed
    patch.half_seconds = elapsed
  }
  if (match.status === "halftime") {
    patch.played_seconds = Math.max(0, tournament?.half_minutes ?? 45) * 60
    patch.second_started_at = now
  }
  if (match.status === "second_half") {
    const total = Math.max(0, tournament?.half_minutes ?? 45) * 60 + phaseElapsedSeconds(match.phase_started_at, match.paused_at ?? null, Date.now())
    patch.played_seconds = total
    patch.full_seconds = total
  }
  if (match.status === "scheduled") {
    const { starters } = squadSize(tournament?.player_count, tournament?.sub_count)
    const homePlayers = players.filter((player) => player.team_id === match.home_team_id)
    const awayPlayers = players.filter((player) => player.team_id === match.away_team_id)
    if (!idList(match.home_xi)) patch.home_xi = startingIds(homePlayers, starters, null)
    if (!idList(match.away_xi)) patch.away_xi = startingIds(awayPlayers, starters, null)
  }
  const updateError = await updateRow(db, "matches", matchId, patch)
  if (updateError) return fail(updateError)
  return Response.json({ status })
}

async function pause(body: Body, db: Db, fail: (message: string, status?: number) => Response) {
  const matchId = whole(body.matchId, 1, 1_000_000_000)
  if (matchId == null) return fail("Unknown match")
  const desk = await loadClock(db, matchId)
  if ("error" in desk) return bad(desk, fail)
  const { match } = desk
  if (match.status === "abandoned") return fail("This match is abandoned")
  if (!PLAYING_PHASES.has(match.status)) return fail("Pause the clock during open play")
  if (match.paused_at) return fail("The clock is already paused")
  const updateError = await updateRow(db, "matches", matchId, { paused_at: new Date().toISOString() })
  if (updateError) return fail(updateError)
  return Response.json({ paused: true })
}

async function resume(body: Body, db: Db, fail: (message: string, status?: number) => Response) {
  const matchId = whole(body.matchId, 1, 1_000_000_000)
  if (matchId == null) return fail("Unknown match")
  const desk = await loadClock(db, matchId)
  if ("error" in desk) return bad(desk, fail)
  const { match } = desk
  if (!match.paused_at) return fail("The clock is already running")
  const started = match.phase_started_at ? Date.parse(match.phase_started_at) : Number.NaN
  const paused = Date.parse(match.paused_at)
  const shift = Number.isFinite(started) && Number.isFinite(paused) ? Math.max(0, Date.now() - paused) : 0
  const phaseStartedAt = Number.isFinite(started) ? new Date(started + shift).toISOString() : new Date().toISOString()
  const updateError = await updateRow(db, "matches", matchId, { paused_at: null, phase_started_at: phaseStartedAt })
  if (updateError) return fail(updateError)
  return Response.json({ paused: false })
}

async function abandon(body: Body, db: Db, fail: (message: string, status?: number) => Response) {
  const matchId = whole(body.matchId, 1, 1_000_000_000)
  if (matchId == null) return fail("Unknown match")
  const reason = cleanReason(body.reason)
  if (!reason) return fail("Say why this match is being closed (up to 200 characters)")
  const desk = await loadClock(db, matchId)
  if ("error" in desk) return bad(desk, fail)
  const { match } = desk
  if (match.status === "finished") return fail("This match is already over")
  if (match.status === "abandoned") return fail("This match is already abandoned")
  const updateError = await updateRow(
    db,
    "matches",
    matchId,
    { status: "abandoned", abandon_reason: reason, paused_at: null },
    ["abandon_reason"],
  )
  if (updateError) return fail(updateError)
  return Response.json({ status: "abandoned", abandonReason: reason })
}

async function setLineup(body: Body, db: Db, fail: (message: string, status?: number) => Response) {
  const matchId = whole(body.matchId, 1, 1_000_000_000)
  const teamId = whole(body.teamId, 1, 1_000_000_000)
  if (matchId == null || teamId == null || !Array.isArray(body.playerIds)) return fail("Name the starting players")
  const ids: number[] = []
  for (const value of body.playerIds) {
    const id = whole(value, 1, 1_000_000_000)
    if (id == null || ids.includes(id)) return fail("Check the starting players")
    ids.push(id)
  }
  if (ids.length < 1 || ids.length > 11) return fail("Name between 1 and 11 starters")
  const desk = await loadDesk(db, matchId)
  if ("error" in desk) return bad(desk, fail)
  const { match, tournament, players } = desk
  if (match.status !== "scheduled") return fail("Name the side before kick-off")
  if (teamId !== match.home_team_id && teamId !== match.away_team_id) return fail("That team is not in this match")
  const side = players.filter((player) => player.team_id === teamId)
  const known = new Set(side.map((player) => player.id))
  if (ids.some((id) => !known.has(id))) return fail("Those players are not on this team")
  const { starters } = squadSize(tournament?.player_count, tournament?.sub_count)
  if (ids.length > starters) return fail(`This tournament starts ${starters} players`)
  const column = teamId === match.home_team_id ? "home_xi" : "away_xi"
  const updateError = await updateRow(db, "matches", matchId, { [column]: ids })
  if (updateError) return fail(updateError)
  return Response.json({ [column]: ids })
}

async function recordEvent(body: Body, db: Db, fail: (message: string, status?: number) => Response) {
  const matchId = whole(body.matchId, 1, 1_000_000_000)
  const playerId = whole(body.playerId, 1, 1_000_000_000)
  const teamId = whole(body.teamId, 1, 1_000_000_000)
  if (matchId == null || playerId == null || teamId == null) return fail("Pick a player")
  if (body.kind !== "goal" && body.kind !== "yellow" && body.kind !== "red") return fail("Unknown event")
  const desk = await loadDesk(db, matchId)
  if ("error" in desk) return bad(desk, fail)
  const { match, tournament, events, players } = desk
  if (teamId !== match.home_team_id && teamId !== match.away_team_id) return fail("That team is not in this match")
  const side = players.filter((player) => player.team_id === teamId)
  if (!side.some((player) => player.id === playerId)) return fail("That player is not on this team")
  const extra = extraMinutesOf(match, tournament)
  if ("error" in extra) return fail(extra.error)
  const limits = squadSize(tournament?.player_count, tournament?.sub_count)
  const named = idList(teamId === match.home_team_id ? match.home_xi : match.away_xi)
  const blocked = refuseCard({
    status: match.status,
    pausedAt: match.paused_at ?? null,
    playerId,
    players: side,
    events,
    teamId,
    starterLimit: limits.starters,
    named,
  })
  if (blocked) return fail(blocked)
  const clock = eventMinute(
    match.status,
    match.phase_started_at ?? null,
    tournament?.half_minutes ?? 45,
    extra.minutes,
    Date.now(),
    match.paused_at ?? null,
    bankedSeconds(match),
  )
  const minute = confirmedMinute(body.minute, clock)
  if (minute == null) return fail("The minute must be from 0 to 150")
  const live = clockSeconds(
    match.status,
    match.phase_started_at ?? null,
    tournament?.half_minutes ?? 45,
    extra.minutes,
    match.paused_at ?? null,
    Date.now(),
    bankedSeconds(match),
  )
  const kind = storedCardKind(body.kind, playerId, events)
  const assistId = body.assistId == null ? null : whole(body.assistId, 1, 1_000_000_000)
  if (kind === "goal" && body.assistId != null && assistId == null) {
    return fail("Pick an assist from the players on the pitch")
  }
  if (kind === "goal" && assistId != null) {
    if (assistId === playerId) return fail("The scorer and the assist must be different players")
    if (!side.some((player) => player.id === assistId)) return fail("The assist is not on this team")
    const assistBlocked = refuseCard({
      status: match.status,
      pausedAt: match.paused_at ?? null,
      playerId: assistId,
      players: side,
      events,
      teamId,
      starterLimit: limits.starters,
      named,
    })
    if (assistBlocked) return fail(assistBlocked)
  }
  const row: Record<string, unknown> = {
    match_id: matchId,
    player_id: playerId,
    team_id: teamId,
    kind,
    minute,
    clock_seconds: recordedSeconds(whole(body.seconds, 0, 20000), minute, live),
  }
  if (kind === "goal" && assistId != null) row.assist_player_id = assistId
  const saved = await insertEvent(db, row, "id,kind,minute")
  if (saved.error) return fail(saved.error)
  return Response.json({ event: saved.data })
}

async function substitute(body: Body, db: Db, fail: (message: string, status?: number) => Response) {
  const matchId = whole(body.matchId, 1, 1_000_000_000)
  const playerId = whole(body.playerId, 1, 1_000_000_000)
  const replacementId = whole(body.replacementId, 1, 1_000_000_000)
  const teamId = whole(body.teamId, 1, 1_000_000_000)
  if (matchId == null || playerId == null || replacementId == null || teamId == null) {
    return fail("Pick the player coming off and the substitute")
  }
  const desk = await loadDesk(db, matchId)
  if ("error" in desk) return bad(desk, fail)
  const { match, tournament, events, players } = desk
  if (teamId !== match.home_team_id && teamId !== match.away_team_id) return fail("That team is not in this match")
  const side = players.filter((player) => player.team_id === teamId)
  if (!side.some((player) => player.id === playerId) || !side.some((player) => player.id === replacementId)) {
    return fail("That player is not on this team")
  }
  const extra = extraMinutesOf(match, tournament)
  if ("error" in extra) return fail(extra.error)
  const limits = squadSize(tournament?.player_count, tournament?.sub_count)
  const named = idList(teamId === match.home_team_id ? match.home_xi : match.away_xi)
  const blocked = refuseSub({
    status: match.status,
    pausedAt: match.paused_at ?? null,
    offId: playerId,
    onId: replacementId,
    players: side,
    events,
    teamId,
    starterLimit: limits.starters,
    subLimit: limits.subs,
    named,
  })
  if (blocked) return fail(blocked)
  const clock = eventMinute(
    match.status,
    match.phase_started_at ?? null,
    tournament?.half_minutes ?? 45,
    extra.minutes,
    Date.now(),
    match.paused_at ?? null,
    bankedSeconds(match),
  )
  const minute = confirmedMinute(body.minute, clock)
  if (minute == null) return fail("The minute must be from 0 to 150")
  const live = clockSeconds(
    match.status,
    match.phase_started_at ?? null,
    tournament?.half_minutes ?? 45,
    extra.minutes,
    match.paused_at ?? null,
    Date.now(),
    bankedSeconds(match),
  )
  const saved = await insertEvent(
    db,
    {
      match_id: matchId,
      player_id: playerId,
      replacement_player_id: replacementId,
      team_id: teamId,
      kind: "substitution",
      minute,
      clock_seconds: recordedSeconds(whole(body.seconds, 0, 20000), minute, live),
    },
    "id,kind,minute,player_id,replacement_player_id",
  )
  if (saved.error) return fail(saved.error)
  return Response.json({ event: saved.data })
}

function missingColumn(message: string) {
  const cached = message.match(/Could not find the '([^']+)' column/i)
  if (cached) return cached[1]
  const pg = message.match(/column (?:[\w"]+\.)?"?([a-z_][a-z0-9_]*)"? does not exist/i)
  return pg?.[1] ?? null
}

const columnCache = new Map<string, string>()

async function readOne(
  db: Db,
  table: string,
  required: string[],
  optional: string[],
  apply: (query: any) => PromiseLike<{ data: any; error: { message: string } | null }>,
) {
  const key = `${table}:${required.join(",")}:${optional.join(",")}`
  const remembered = columnCache.get(key)
  if (remembered) {
    const hit = await apply(db.from(table).select(remembered))
    if (!hit.error) return { data: hit.data, error: null as string | null }
    columnCache.delete(key)
  }
  const left = [...optional]
  for (;;) {
    const columns = [...required, ...left].join(",")
    const result = await apply(db.from(table).select(columns))
    if (!result.error) {
      columnCache.set(key, columns)
      return { data: result.data, error: null as string | null }
    }
    const missing = missingColumn(result.error.message)
    const index = missing ? left.indexOf(missing) : -1
    if (index === -1) return { data: null, error: result.error.message }
    left.splice(index, 1)
  }
}

function idList(value: unknown) {
  if (!Array.isArray(value)) return null
  const ids: number[] = []
  for (const item of value) {
    const id = typeof item === "number" ? item : typeof item === "string" ? Number(item) : Number.NaN
    if (!Number.isInteger(id) || ids.includes(id)) continue
    ids.push(id)
  }
  return ids.length ? ids : null
}

function whole(value: unknown, min: number, max: number) {
  if (typeof value !== "number" || !Number.isInteger(value)) return null
  if (value < min || value > max) return null
  return value
}

function confirmedMinute(value: unknown, clock: number) {
  if (value == null) return clock
  return whole(value, 0, 150)
}

async function addTime(body: Body, db: Db, fail: (message: string, status?: number) => Response) {
  const matchId = whole(body.matchId, 1, 1_000_000_000)
  const minutes = whole(body.minutes, 0, 30)
  if (matchId == null || minutes == null) return fail("Added time must be 0–30 minutes")
  const desk = await loadClock(db, matchId)
  if ("error" in desk) return bad(desk, fail)
  const { match, tournament } = desk
  const column = match.status === "first_half" ? "first_added" : match.status === "second_half" ? "second_added" : null
  if (!column) return fail("Added time is set while that half is being played")
  if (!Object.prototype.hasOwnProperty.call(match, column)) {
    return fail("The database is missing added time. Run the latest SQL migration in the Supabase SQL editor.")
  }
  if (match[column] != null) return fail("Added time is already set for this half")
  const extra = extraMinutesOf(match, tournament)
  const at = clockSeconds(
    match.status,
    match.phase_started_at ?? null,
    tournament?.half_minutes ?? 45,
    "minutes" in extra ? extra.minutes : 0,
    match.paused_at ?? null,
    Date.now(),
    bankedSeconds(match),
  )
  const atColumn = column === "first_added" ? "first_added_at" : "second_added_at"
  const updateError = await updateRow(db, "matches", matchId, { [column]: minutes, [atColumn]: at })
  if (updateError) return fail(updateError)
  return Response.json({ minutes })
}

async function insertEvent(db: Db, row: Record<string, unknown>, select: string) {
  const next = { ...row }
  let lastError = "Could not save"
  for (;;) {
    const { data, error } = await db.from("match_events").insert(next).select(select).single()
    if (!error) return { data, error: null as string | null }
    lastError = error.message as string
    const missing = missingColumn(lastError)
    if (!missing || !Object.prototype.hasOwnProperty.call(next, missing) || missing === "minute" || missing === "kind") {
      return { data: null, error: lastError }
    }
    delete next[missing]
  }
}

function bankedSeconds(match: { played_seconds?: number | null }) {
  if (!Object.prototype.hasOwnProperty.call(match, "played_seconds")) return null
  return typeof match.played_seconds === "number" ? match.played_seconds : 0
}

function cleanReason(value: unknown) {
  if (typeof value !== "string") return null
  const reason = value.trim().replace(/\s+/g, " ")
  if (reason.length < 1 || reason.length > 200) return null
  return reason
}

async function updateRow(
  db: Db,
  table: string,
  id: number,
  patch: Record<string, unknown>,
  keep: string[] = [],
) {
  const next = { ...patch }
  let lastError = "Could not save"
  for (;;) {
    if (Object.keys(next).length === 0) return lastError
    const { error } = await db.from(table).update(next).eq("id", id)
    if (!error) return null
    lastError = error.message as string
    const missing = missingColumn(lastError)
    if (!missing || !Object.prototype.hasOwnProperty.call(next, missing) || keep.includes(missing)) return lastError
    delete next[missing]
  }
}

type RefMatch = {
  status: string
  started_at: string | null
  phase_started_at: string | null
  home_team_id: number
  away_team_id: number
  tournament_id: number
  paused_at?: string | null
  extra_minutes?: number | null
  played_seconds?: number | null
  half_seconds?: number | null
  full_seconds?: number | null
  second_started_at?: string | null
  first_added?: number | null
  second_added?: number | null
  first_added_at?: number | null
  second_added_at?: number | null
  home_xi?: unknown
  away_xi?: unknown
}

type RefTournament = {
  half_minutes?: number
  extra_minutes?: number
  player_count?: number | null
  sub_count?: number | null
}

type RefPlayer = { id: number; team_id: number; shirt_number: number | null }

async function loadClock(
  db: Db,
  matchId: number,
): Promise<{ error: string } | { match: RefMatch; tournament: RefTournament | null }> {
  const matchResult = await readOne(
    db,
    "matches",
    ["id", "status", "started_at", "phase_started_at", "home_team_id", "away_team_id", "tournament_id"],
    ["paused_at", "extra_minutes", "home_xi", "away_xi", "played_seconds", "half_seconds", "full_seconds", "first_added", "second_added", "first_added_at", "second_added_at", "second_started_at"],
    (query) => query.eq("id", matchId).maybeSingle(),
  )
  if (matchResult.error) return { error: matchResult.error }
  const match = matchResult.data as RefMatch | null
  if (!match) return { error: "Unknown match" }
  const tournamentResult = await readOne(
    db,
    "tournaments",
    ["id", "half_minutes", "extra_minutes"],
    ["player_count", "sub_count"],
    (query) => query.eq("id", match.tournament_id).maybeSingle(),
  )
  if (tournamentResult.error) return { error: tournamentResult.error }
  return { match, tournament: tournamentResult.data as RefTournament | null }
}

async function loadPlayers(db: Db, match: RefMatch) {
  const { data, error } = await db
    .from("players")
    .select("id,team_id,name,shirt_number")
    .in("team_id", [match.home_team_id, match.away_team_id])
  if (error) return { error: error.message as string }
  return (data ?? []) as RefPlayer[]
}

async function loadDesk(
  db: Db,
  matchId: number,
): Promise<{ error: string } | { match: RefMatch; tournament: RefTournament | null; events: DeskEvent[]; players: RefPlayer[] }> {
  const clock = await loadClock(db, matchId)
  if ("error" in clock) return clock
  const [eventsResult, players] = await Promise.all([
    readOne(
      db,
      "match_events",
      ["id", "player_id", "team_id", "kind", "minute"],
      ["replacement_player_id", "assist_player_id"],
      (query) => query.eq("match_id", matchId).order("id"),
    ),
    loadPlayers(db, clock.match),
  ])
  if (eventsResult.error) return { error: eventsResult.error }
  if ("error" in players) return { error: players.error }
  return {
    match: clock.match,
    tournament: clock.tournament,
    events: (eventsResult.data ?? []) as DeskEvent[],
    players,
  }
}

function extraMinutesOf(
  match: { extra_minutes?: unknown },
  tournament: { extra_minutes?: number } | null,
): { minutes: number } | { error: string } {
  if (Object.prototype.hasOwnProperty.call(match, "extra_minutes")) {
    if (typeof match.extra_minutes !== "number") {
      return { error: "Extra time is missing on this match. Run the latest SQL migration in the Supabase SQL editor." }
    }
    return { minutes: match.extra_minutes }
  }
  return { minutes: tournament?.extra_minutes ?? 0 }
}
