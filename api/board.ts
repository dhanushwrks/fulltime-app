import { withSupabase } from "@supabase/server"
import { leaderboards, matchScore } from "../shared/leaderboard.js"
import { isLive, tournamentStatus } from "../shared/match.js"
import { toNodeHandler } from "../server/vercel-node.js"

type TeamRow = {
  id: number
  name: string
  players: Array<{ id: number; name: string; shirt_number: number | null; team_id: number }>
}

type MatchRow = {
  id: number
  tournament_id: number
  round: number
  home_team_id: number
  away_team_id: number
  status: string
  started_at: string | null
  phase_started_at: string | null
  extra_minutes?: number | null
  played_seconds?: number | null
  half_seconds?: number | null
  full_seconds?: number | null
  second_started_at?: string | null
  first_added?: number | null
  second_added?: number | null
  first_added_at?: number | null
  second_added_at?: number | null
  paused_at?: string | null
  home_xi?: number[] | null
  away_xi?: number[] | null
  abandon_reason?: string | null
  stage?: string | null
  kickoff_at?: string | null
  home: { id: number; name: string } | { id: number; name: string }[] | null
  away: { id: number; name: string } | { id: number; name: string }[] | null
}

type EventRow = {
  id: number
  match_id: number
  player_id: number
  team_id: number
  kind: string
  minute: number | null
  clock_seconds?: number | null
  created_at?: string | null
  replacement_player_id?: number | null
  assist_player_id?: number | null
}

type QueryResult = { data: unknown; error: { message: string } | null }

function one<T>(value: T | T[] | null) {
  if (Array.isArray(value)) return value[0] ?? null
  return value
}

function missingColumn(message: string) {
  const cached = message.match(/Could not find the '([^']+)' column/i)
  if (cached) return cached[1]
  const pg = message.match(/column (?:[\w"]+\.)?"?([a-z_][a-z0-9_]*)"? does not exist/i)
  return pg?.[1] ?? null
}

function explain(message: string) {
  if (
    /player_count|sub_count|extra_minutes|paused_at|home_xi|away_xi|replacement_player_id|assist_player_id|abandon_reason|start_date|location|fixture_type|stage|played_seconds|first_added|second_added|half_seconds|full_seconds|first_added_at|second_added_at|clock_seconds|second_started_at|kickoff_at/i.test(message) &&
    /does not exist|schema cache|could not find/i.test(message)
  ) {
    return "The database is missing a match-desk column. Run the latest SQL migrations in the Supabase SQL editor."
  }
  return message
}

const columnCache = new Map<string, string>()

async function selectFlexible(
  run: (columns: string) => PromiseLike<QueryResult>,
  required: string[],
  optional: string[],
) {
  const key = `${required.join(",")}|${optional.join(",")}`
  const remembered = columnCache.get(key)
  if (remembered) {
    const hit = await run(remembered)
    if (!hit.error) return { data: hit.data, error: null as string | null }
    columnCache.delete(key)
  }
  const left = [...optional]
  for (;;) {
    const columns = [...required, ...left].join(",")
    const result = await run(columns)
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

export const board = withSupabase({ auth: "publishable" }, async (req, ctx) => {
  if (req.method !== "GET") {
    return Response.json({ message: "Method not allowed" }, { status: 405 })
  }

  const url = new URL(req.url)
  const tournamentId = url.searchParams.get("tournament")
  const matchId = url.searchParams.get("match")
  if (!tournamentId && !matchId) {
    const [tournamentResult, { data: matches, error: matchError }] = await Promise.all([
      selectFlexible(
        (columns) => ctx.supabase.from("tournaments").select(columns).order("created_at", { ascending: false }),
        ["id", "name", "half_minutes", "extra_minutes", "rounds", "created_at"],
        ["player_count", "sub_count", "start_date", "location", "fixture_type"],
      ),
      ctx.supabase.from("matches").select("tournament_id,status"),
    ])
    if (tournamentResult.error || matchError) {
      return Response.json(
        { message: explain(tournamentResult.error || matchError?.message || "Could not load scores") },
        { status: 400 },
      )
    }
    const tournaments = (tournamentResult.data ?? []) as Array<Record<string, unknown> & { id: number }>
    const summary = tournaments.map((tournament) => {
      const rows = (matches ?? []).filter((match) => match.tournament_id === tournament.id)
      return {
        ...tournament,
        fixtures: rows.length,
        live: rows.filter((match) => isLive(match.status)).length,
        status: tournamentStatus(rows),
      }
    })
    return Response.json({ tournaments: summary })
  }

  let id = Number(tournamentId)
  if (matchId) {
    const wanted = Number(matchId)
    if (!Number.isInteger(wanted)) return Response.json({ message: "Unknown match" }, { status: 404 })
    const { data: located, error: locateError } = await ctx.supabase
      .from("matches")
      .select("tournament_id")
      .eq("id", wanted)
      .maybeSingle()
    if (locateError) return Response.json({ message: explain(locateError.message) }, { status: 400 })
    if (!located) return Response.json({ message: "Unknown match" }, { status: 404 })
    id = located.tournament_id
  }
  if (!Number.isInteger(id)) {
    return Response.json({ message: "Unknown tournament" }, { status: 404 })
  }

  const [tournamentResult, teamResult, matchResult] = await Promise.all([
    selectFlexible(
      (columns) => ctx.supabase.from("tournaments").select(columns).eq("id", id).maybeSingle(),
      ["id", "name", "half_minutes", "extra_minutes", "rounds"],
      ["player_count", "sub_count", "start_date", "location", "fixture_type"],
    ),
    ctx.supabase.from("teams").select("id,name,players(id,team_id,name,shirt_number)").eq("tournament_id", id).order("id"),
    selectFlexible(
      (columns) => ctx.supabase.from("matches").select(columns).eq("tournament_id", id).order("round").order("id"),
      [
        "id",
        "tournament_id",
        "round",
        "home_team_id",
        "away_team_id",
        "status",
        "started_at",
        "phase_started_at",
        "home:teams!matches_home_team_id_fkey(id,name)",
        "away:teams!matches_away_team_id_fkey(id,name)",
      ],
      ["extra_minutes", "paused_at", "home_xi", "away_xi", "abandon_reason", "stage", "played_seconds", "half_seconds", "full_seconds", "first_added", "second_added", "first_added_at", "second_added_at", "second_started_at", "kickoff_at"],
    ),
  ])
  if (tournamentResult.error) return Response.json({ message: explain(tournamentResult.error) }, { status: 400 })
  const tournament = tournamentResult.data as Record<string, unknown> | null
  if (!tournament) return Response.json({ message: "Unknown tournament" }, { status: 404 })
  if (teamResult.error) return Response.json({ message: explain(teamResult.error.message) }, { status: 400 })
  const teams = teamResult.data
  if (matchResult.error) return Response.json({ message: explain(matchResult.error) }, { status: 400 })

  const matchRows = (matchResult.data ?? []) as MatchRow[]
  const matchIds = matchRows.map((match) => match.id)
  const eventResult = matchIds.length
    ? await selectFlexible(
        (columns) => ctx.supabase.from("match_events").select(columns).in("match_id", matchIds).order("id"),
        ["id", "match_id", "player_id", "team_id", "kind", "minute", "created_at"],
        ["replacement_player_id", "assist_player_id", "clock_seconds"],
      )
    : { data: [] as unknown, error: null as string | null }
  if (eventResult.error) return Response.json({ message: explain(eventResult.error) }, { status: 400 })

  const teamRows = (teams ?? []) as TeamRow[]
  const eventRows = (eventResult.data ?? []) as EventRow[]
  const boardMatches = matchRows.map((match) => ({
    ...match,
    home: one(match.home),
    away: one(match.away),
    score: matchScore(match, eventRows),
  }))

  return Response.json({
    tournament,
    teams: teamRows,
    matches: boardMatches,
    events: eventRows,
    ...leaderboards(teamRows, eventRows),
  })
})

export default toNodeHandler(board)
