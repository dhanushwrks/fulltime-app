import { useEffect, useMemo, useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import { Console } from "../components/Console"
import { Loader, Spinner } from "../components/Loader"
import { adminCall, loadBoard } from "../lib/api"
import { useSession } from "../lib/session"
import { supabase } from "../lib/supabase"

type Phase = "upcoming" | "inprogress" | "completed"
type Filter = "all" | Phase

type TournamentCard = {
  id: number
  name: string
  rounds: number
  fixtures: number
  live: number
  status?: Phase
  location?: string | null
  start_date?: string | null
  fixture_type?: string | null
  half_minutes?: number
  player_count?: number
}

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "upcoming", label: "Upcoming" },
  { id: "inprogress", label: "In progress" },
  { id: "completed", label: "Completed" },
]

function phaseOf(tournament: TournamentCard): Phase {
  if (tournament.status === "inprogress" || tournament.status === "completed" || tournament.status === "upcoming") {
    return tournament.status
  }
  if (tournament.live > 0) return "inprogress"
  return "upcoming"
}

function phaseLabel(phase: Phase) {
  if (phase === "inprogress") return "In progress"
  if (phase === "completed") return "Completed"
  return "Upcoming"
}

function fixtureLabel(type: string | null | undefined) {
  if (type === "knockout") return "Knockout"
  if (type === "pools") return "Pools"
  return "Round robin"
}

function formatStart(value: string | null | undefined) {
  if (!value) return ""
  const [year, month, day] = value.split("-").map(Number)
  if (!year || !month || !day) return value
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

export function HomePage() {
  const { isAdmin } = useSession()
  const [tournaments, setTournaments] = useState<TournamentCard[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [creating, setCreating] = useState(false)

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

  const counts = useMemo(() => {
    const tally = { all: tournaments.length, upcoming: 0, inprogress: 0, completed: 0 }
    for (const tournament of tournaments) tally[phaseOf(tournament)] += 1
    return tally
  }, [tournaments])

  const visible = tournaments.filter((tournament) => {
    const phase = phaseOf(tournament)
    if (filter !== "all" && phase !== filter) return false
    const haystack = `${tournament.name} ${tournament.location ?? ""}`.toLowerCase()
    return haystack.includes(query.trim().toLowerCase())
  })

  return (
    <Console title="Fulltime" section="tournaments" subtitle="Tournaments">
      {isAdmin ? (
        <div className="inset">
          <button className="go-btn" type="button" onClick={() => setCreating(true)}>
            New tournament
          </button>
        </div>
      ) : null}
      <label className="tournament-search">
        <span className="sr-only">Search tournaments</span>
        <input
          value={query}
          placeholder="Search name or location"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="status-filters" role="tablist" aria-label="Tournament status">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.label} {counts[item.id]}
          </button>
        ))}
      </div>
      {loading ? <Loader label="Loading tournaments" /> : null}
      {error ? <p className="error inset">{error}</p> : null}
      {!loading && !error && tournaments.length === 0 ? (
        <p className="empty inset">No tournaments yet. {isAdmin ? "Create the first one." : "An admin can add one."}</p>
      ) : null}
      {!loading && !error && tournaments.length > 0 && visible.length === 0 ? (
        <p className="empty inset">Nothing matches that search.</p>
      ) : null}
      <div className="home-list">
        {visible.map((tournament) => {
          const phase = phaseOf(tournament)
          const when = formatStart(tournament.start_date)
          const place = tournament.location?.trim()
          const meta = [
            when,
            fixtureLabel(tournament.fixture_type),
            tournament.fixture_type === "knockout"
              ? "Playing rounds"
              : tournament.fixture_type === "pools"
                ? "Pool A and B"
                : `${tournament.rounds} round${tournament.rounds === 1 ? "" : "s"}`,
            tournament.live > 0 ? `${tournament.live} live` : `${tournament.fixtures} fixture${tournament.fixtures === 1 ? "" : "s"}`,
          ].filter(Boolean)
          return (
            <Link key={tournament.id} className="tournament-card" to={`/t/${tournament.id}`}>
              <div className="tournament-top">
                <strong>{tournament.name}</strong>
                <span className={`status-pill ${phase}`}>{phaseLabel(phase)}</span>
              </div>
              {place ? <p className="place">{place}</p> : null}
              <p className="meta">{meta.join(" · ")}</p>
            </Link>
          )
        })}
      </div>
      {creating ? <CreateTournament onClose={() => setCreating(false)} /> : null}
    </Console>
  )
}

function CreateTournament({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const [name, setName] = useState("")
  const [playerCount, setPlayerCount] = useState(11)
  const [subCount, setSubCount] = useState(7)
  const [startDate, setStartDate] = useState("")
  const [location, setLocation] = useState("")
  const [fixtureType, setFixtureType] = useState<"round_robin" | "pools" | "knockout">("round_robin")
  const [rounds, setRounds] = useState(1)
  const [halfMinutes, setHalfMinutes] = useState(45)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const titleId = "new-tournament-title"

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const body = await adminCall({
        action: "createTournament",
        name,
        playerCount,
        subCount,
        startDate,
        location,
        fixtureType,
        rounds: fixtureType === "knockout" ? 1 : rounds,
        halfMinutes,
      })
      navigate(`/t/${body.tournament.id}/teams`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create")
      setBusy(false)
    }
  }

  return (
    <div className="dialog-back" role="presentation" onClick={() => { if (!busy) onClose() }}>
      <div
        className="dialog add-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId}>New tournament</h2>
        <form className="form" onSubmit={onSubmit}>
          <label>
            Name
            <input value={name} required maxLength={80} onChange={(event) => setName(event.target.value)} />
          </label>
          <label>
            Location
            <input value={location} required maxLength={80} onChange={(event) => setLocation(event.target.value)} />
          </label>
          <label>
            Start date
            <input type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
          </label>
          <div className="pair">
            <label>
              Players
              <input type="number" min={1} max={11} step={1} value={playerCount} onChange={(event) => setPlayerCount(Number(event.target.value))} />
            </label>
            <label>
              Subs
              <input type="number" min={0} max={12} step={1} value={subCount} onChange={(event) => setSubCount(Number(event.target.value))} />
            </label>
          </div>
          <p className="muted">Players is how many start. Subs sit on the bench. A team can list {playerCount + subCount}.</p>
          <div className="segment squad-tabs" role="tablist" aria-label="Fixture type">
            <button type="button" aria-pressed={fixtureType === "round_robin"} onClick={() => setFixtureType("round_robin")}>
              Round robin
            </button>
            <button type="button" aria-pressed={fixtureType === "pools"} onClick={() => setFixtureType("pools")}>
              Pools
            </button>
            <button type="button" aria-pressed={fixtureType === "knockout"} onClick={() => setFixtureType("knockout")}>
              Knockout
            </button>
          </div>
          <div className="pair">
            <label>
              Half (min)
              <input type="number" min={1} max={45} step={1} value={halfMinutes} onChange={(event) => setHalfMinutes(Number(event.target.value))} />
            </label>
            <label>
              Rounds
              <input
                type="number"
                min={1}
                max={8}
                step={1}
                value={fixtureType === "knockout" ? 1 : rounds}
                disabled={fixtureType === "knockout"}
                onChange={(event) => setRounds(Number(event.target.value))}
              />
            </label>
          </div>
          <p className="muted">
            {fixtureType === "knockout"
              ? "Knockout pairs the teams, then each later round is built from the winners."
              : fixtureType === "pools"
                ? "Pool A and Pool B play among themselves. The top two from each pool meet in the semis, then the final. Rounds is how many times they meet inside the pool."
                : "Rounds is how many times every team plays each other."}
          </p>
          {error ? <p className="error" role="alert">{error}</p> : null}
          <div className="dialog-actions">
            <button type="button" className="secondary" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button className="go-btn" type="submit" disabled={busy}>
              {busy ? <Spinner /> : null}
              {busy ? "Creating" : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
