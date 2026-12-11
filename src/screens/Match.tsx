import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { adminCall, loadBoard } from "../lib/api"
import { useSession } from "../lib/session"
import { supabase } from "../lib/supabase"
import { phaseLabel, whistleLabel } from "../../shared/match"

type Player = { id: number; name: string; shirt_number: number | null; team_id: number }
type Team = { id: number; name: string; players: Player[] }
type MatchRow = {
  id: number
  round: number
  status: string
  home_team_id: number
  away_team_id: number
  home: { name: string } | null
  away: { name: string } | null
  score: { home: number; away: number }
}
type EventRow = {
  id: number
  match_id: number
  player_id: number
  team_id: number
  kind: string
  minute: number | null
}
type Detail = {
  tournament: { id: number; name: string; extra_minutes: number }
  teams: Team[]
  matches: MatchRow[]
  events: EventRow[]
}

export function MatchPage() {
  const { id } = useParams()
  const matchId = Number(id)
  const { isAdmin } = useSession()
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stop = false
    const refresh = () =>
      fetchMatch(matchId)
        .then((next) => {
          if (!stop) {
            setDetail(next)
            setError(null)
          }
        })
        .catch((reason: Error) => {
          if (!stop) setError(reason.message)
        })
    refresh()
    const timer = window.setInterval(refresh, 4000)
    const channel = supabase
      .channel(`match-${matchId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "match_events" }, refresh)
      .subscribe()
    return () => {
      stop = true
      window.clearInterval(timer)
      supabase.removeChannel(channel)
    }
  }, [matchId])

  async function run(payload: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    try {
      await adminCall(payload)
      const next = await fetchMatch(matchId)
      setDetail(next)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save")
    } finally {
      setBusy(false)
    }
  }

  if (error && !detail) return <p className="error">{error}</p>
  if (!detail) return <p className="muted">Loading match…</p>
  const match = detail.matches.find((row) => row.id === matchId)
  if (!match) return <p className="error">That fixture is not on the sheet.</p>
  const events = detail.events.filter((event) => event.match_id === match.id)
  const home = detail.teams.find((team) => team.id === match.home_team_id)
  const away = detail.teams.find((team) => team.id === match.away_team_id)
  const names = new Map(detail.teams.flatMap((team) => team.players.map((player) => [player.id, player.name])))

  return (
    <section>
      <p className="kicker">
        <Link to={`/t/${detail.tournament.id}`}>{detail.tournament.name}</Link>
        <span>Round {match.round}</span>
      </p>
      <p className={match.status === "finished" ? "phase" : "phase live"}>{phaseLabel(match.status)}</p>
      <div className="scoreboard">
        <div>
          <strong>{match.score.home}</strong>
          <span>{match.home?.name}</span>
        </div>
        <div>
          <strong>{match.score.away}</strong>
          <span>{match.away?.name}</span>
        </div>
      </div>
      {error ? <p className="error">{error}</p> : null}

      {isAdmin && match.status !== "finished" ? (
        <button
          className="whistle"
          type="button"
          disabled={busy}
          onClick={() => run({ action: "whistle", matchId: match.id })}
        >
          {whistleLabel(match.status, detail.tournament.extra_minutes)}
        </button>
      ) : null}

      {isAdmin && events.length > 0 ? (
        <button className="ghost" type="button" disabled={busy} onClick={() => run({ action: "undoEvent", matchId: match.id })}>
          Undo last note
        </button>
      ) : null}

      <h2>Notes</h2>
      {events.length === 0 ? <p className="empty">No goals or cards yet.</p> : null}
      <ul className="notes">
        {events.map((event) => (
          <li key={event.id}>
            <b className={event.kind}>{event.kind === "goal" ? "Goal" : event.kind === "yellow" ? "Yellow" : "Red"}</b>
            <span>{names.get(event.player_id) ?? "Player"}</span>
            <em>{event.minute == null ? "" : `${event.minute}'`}</em>
          </li>
        ))}
      </ul>

      {isAdmin ? (
        <>
          <h2>Home</h2>
          <PlayerDesk team={home} busy={busy} onAct={(player, kind) => run({ action: "recordEvent", matchId: match.id, playerId: player.id, teamId: player.team_id, kind })} />
          <h2>Away</h2>
          <PlayerDesk team={away} busy={busy} onAct={(player, kind) => run({ action: "recordEvent", matchId: match.id, playerId: player.id, teamId: player.team_id, kind })} />
        </>
      ) : null}
    </section>
  )
}

function PlayerDesk({
  team,
  busy,
  onAct,
}: {
  team: Team | undefined
  busy: boolean
  onAct: (player: Player, kind: "goal" | "yellow" | "red") => void
}) {
  if (!team || team.players.length === 0) return <p className="empty">No players on this side yet.</p>
  return (
    <ul className="players">
      {team.players.map((player) => (
        <li key={player.id}>
          <span>
            {player.shirt_number ? <em>{player.shirt_number}</em> : null}
            {player.name}
          </span>
          <span className="acts">
            <button type="button" disabled={busy} onClick={() => onAct(player, "goal")}>
              Goal
            </button>
            <button type="button" className="yellow" disabled={busy} onClick={() => onAct(player, "yellow")}>
              Y
            </button>
            <button type="button" className="red" disabled={busy} onClick={() => onAct(player, "red")}>
              R
            </button>
          </span>
        </li>
      ))}
    </ul>
  )
}

async function fetchMatch(matchId: number) {
  const list = await loadBoard()
  for (const tournament of list.tournaments as Array<{ id: number }>) {
    const detail = (await loadBoard(tournament.id)) as Detail
    if (detail.matches.some((match) => match.id === matchId)) return detail
  }
  throw new Error("That fixture is not on the sheet.")
}
