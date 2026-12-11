import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { loadBoard } from "../lib/api"
import { supabase } from "../lib/supabase"

type TournamentCard = {
  id: number
  name: string
  rounds: number
  fixtures: number
  live: number
}

export function HomePage() {
  const [tournaments, setTournaments] = useState<TournamentCard[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let stop = false
    const refresh = () =>
      loadBoard()
        .then((body) => {
          if (!stop) {
            setTournaments(body.tournaments ?? [])
            setError(null)
          }
        })
        .catch((reason: Error) => {
          if (!stop) setError(reason.message)
        })
        .finally(() => {
          if (!stop) setLoading(false)
        })

    refresh()
    const timer = window.setInterval(refresh, 8000)
    const channel = supabase
      .channel("home-matches")
      .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "tournaments" }, refresh)
      .subscribe()
    return () => {
      stop = true
      window.clearInterval(timer)
      supabase.removeChannel(channel)
    }
  }, [])

  return (
    <section>
      <h1>Tournaments</h1>
      {loading ? <p className="muted">Loading fixtures…</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {!loading && !error && tournaments.length === 0 ? (
        <p className="empty">No tournaments yet. An admin can open the desk and add one.</p>
      ) : null}
      <div className="stack">
        {tournaments.map((tournament) => (
          <Link key={tournament.id} className="card link-card" to={`/t/${tournament.id}`}>
            <div>
              <strong>{tournament.name}</strong>
              <span>
                {tournament.fixtures} fixture{tournament.fixtures === 1 ? "" : "s"} · {tournament.rounds} round
                {tournament.rounds === 1 ? "" : "s"}
              </span>
            </div>
            {tournament.live > 0 ? <em className="live">Live</em> : <em>Sheet</em>}
          </Link>
        ))}
      </div>
    </section>
  )
}
