import { useEffect, useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import { adminCall, loadBoard } from "../lib/api"
import { useSession } from "../lib/session"

export function AdminPage() {
  const { isAdmin, ready, email } = useSession()

  if (!ready) return <p className="muted">Checking the desk…</p>
  if (!email) {
    return (
      <section>
        <h1>Desk</h1>
        <p className="empty">Admins sign in from Account. Viewers can read fixtures without one.</p>
        <Link className="whistle link-button" to="/account">
          Account
        </Link>
      </section>
    )
  }
  if (!isAdmin) {
    return (
      <section>
        <h1>Desk</h1>
        <p className="empty">This account is a viewer. Fixtures and scores are on the home sheet.</p>
      </section>
    )
  }
  return <CreateTournament />
}

function CreateTournament() {
  const navigate = useNavigate()
  const [name, setName] = useState("")
  const [halfMinutes, setHalfMinutes] = useState(45)
  const [rounds, setRounds] = useState(1)
  const [playerCount, setPlayerCount] = useState(11)
  const [subCount, setSubCount] = useState(7)
  const [startDate, setStartDate] = useState("")
  const [location, setLocation] = useState("")
  const [fixtureType, setFixtureType] = useState<"round_robin" | "pools" | "knockout">("round_robin")
  const [list, setList] = useState<Array<{ id: number; name: string }>>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const roster = playerCount + subCount

  useEffect(() => {
    loadBoard()
      .then((body) => setList(body.tournaments ?? []))
      .catch((reason: Error) => setError(reason.message))
  }, [])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const body = await adminCall({
        action: "createTournament",
        name,
        halfMinutes,
        rounds: fixtureType === "knockout" ? 1 : rounds,
        playerCount,
        subCount,
        startDate,
        location,
        fixtureType,
      })
      navigate(`/t/${body.tournament.id}/teams`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create")
      setBusy(false)
    }
  }

  return (
    <section>
      <h1>Desk</h1>
      <form className="form" onSubmit={onSubmit}>
        <label>
          Tournament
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
        <div className="segment">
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
        <div className="pair">
          <label>
            Starters
            <input type="number" min={1} max={11} step={1} value={playerCount} onChange={(event) => setPlayerCount(Number(event.target.value))} />
          </label>
          <label>
            Subs
            <input type="number" min={0} max={12} step={1} value={subCount} onChange={(event) => setSubCount(Number(event.target.value))} />
          </label>
        </div>
        <p className="muted">
          {fixtureType === "knockout"
            ? "Knockout pairs the teams, then each later round is built from the winners."
            : fixtureType === "pools"
              ? "Pool A and Pool B play among themselves. The top two from each pool reach the semis and final."
              : "Rounds is how many times every team plays each other."}{" "}
          Each team can list {roster} players ({playerCount} starting and {subCount} subs). Extra time is set on each match.
        </p>
        {error ? <p className="error">{error}</p> : null}
        <button className="whistle" type="submit" disabled={busy}>
          Create
        </button>
      </form>
      <h2>Open</h2>
      <div className="stack">
        {list.map((tournament) => (
          <Link key={tournament.id} className="card link-card" to={`/t/${tournament.id}`}>
            <strong>{tournament.name}</strong>
          </Link>
        ))}
      </div>
    </section>
  )
}
