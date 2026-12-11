import { useEffect, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { VectorMark } from "../components/VectorMark"
import { loadBoard } from "../lib/api"
import { supabase } from "../lib/supabase"
import { phaseLabel } from "../../shared/match"

type Side = { id?: number; name: string } | null

type Board = {
  tournament: { id: number; name: string; rounds: number }
  teams: Array<{ id: number; name: string }>
  matches: Array<{
    id: number
    round: number
    status: string
    home: Side
    away: Side
    score: { home: number; away: number }
  }>
  scorers: Array<{ playerId: number; name: string; team: string; goals: number }>
  cards: Array<{ playerId: number; name: string; team: string; yellow: number; red: number }>
}

export function TournamentPage() {
  const { id } = useParams()
  const tournamentId = Number(id)
  const [board, setBoard] = useState<Board | null>(null)
  const [tab, setTab] = useState<"fixtures" | "scorers" | "cards">("fixtures")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!Number.isInteger(tournamentId)) return
    let stop = false
    const refresh = () =>
      loadBoard(tournamentId)
        .then((body) => {
          if (!stop) {
            setBoard(body)
            setError(null)
          }
        })
        .catch((reason: Error) => {
          if (!stop) setError(reason.message)
        })
    refresh()
    const timer = window.setInterval(refresh, 5000)
    const channel = supabase
      .channel(`tournament-${tournamentId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "match_events" }, refresh)
      .subscribe()
    return () => {
      stop = true
      window.clearInterval(timer)
      supabase.removeChannel(channel)
    }
  }, [tournamentId])

  if (error) return <p className="error">{error}</p>
  if (!board) return <p className="muted">Loading…</p>

  const rounds = [...new Set(board.matches.map((match) => match.round))]

  return (
    <section>
      <p className="kicker">
        <Link to="/">Tournaments</Link>
      </p>
      <h1>{board.tournament.name}</h1>
      <div className="segment" role="tablist">
        {(
          [
            ["fixtures", "Fixtures"],
            ["scorers", "Scorers"],
            ["cards", "Cards"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "fixtures" ? (
        rounds.length === 0 ? (
          <p className="empty">Fixtures appear when an admin sets the rounds and adds two teams.</p>
        ) : (
          rounds.map((round) => (
            <div key={round} className="round">
              <h2>Round {round}</h2>
              {board.matches
                .filter((match) => match.round === round)
                .map((match) => (
                  <Link key={match.id} className="fixture" to={`/m/${match.id}`}>
                    <span className="side">
                      <VectorMark kind="team" id={match.home?.id} name={match.home?.name ?? "Home"} size={28} />
                      <span className="name">{match.home?.name ?? "Home"}</span>
                    </span>
                    <strong>
                      {match.status === "scheduled" ? "–" : match.score.home}
                      <small>{phaseLabel(match.status)}</small>
                      {match.status === "scheduled" ? "–" : match.score.away}
                    </strong>
                    <span className="side away">
                      <VectorMark kind="team" id={match.away?.id} name={match.away?.name ?? "Away"} size={28} />
                      <span className="name">{match.away?.name ?? "Away"}</span>
                    </span>
                  </Link>
                ))}
            </div>
          ))
        )
      ) : null}

      {tab === "scorers" ? (
        board.scorers.length === 0 ? (
          <p className="empty">No goals yet.</p>
        ) : (
          <ol className="board">
            {board.scorers.map((row, index) => (
              <li key={row.playerId}>
                <em className="rank">{index + 1}</em>
                <VectorMark kind="player" id={row.playerId} name={row.name} size={28} />
                <span>
                  {row.name}
                  <small>{row.team}</small>
                </span>
                <strong>{row.goals}</strong>
              </li>
            ))}
          </ol>
        )
      ) : null}

      {tab === "cards" ? (
        board.cards.length === 0 ? (
          <p className="empty">No cards yet.</p>
        ) : (
          <ol className="board">
            {board.cards.map((row) => (
              <li key={row.playerId}>
                <VectorMark kind="player" id={row.playerId} name={row.name} size={28} />
                <span>
                  {row.name}
                  <small>{row.team}</small>
                </span>
                <b className="yellow">{row.yellow}</b>
                <b className="red">{row.red}</b>
              </li>
            ))}
          </ol>
        )
      ) : null}
    </section>
  )
}
