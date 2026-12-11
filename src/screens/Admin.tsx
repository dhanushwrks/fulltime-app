import { useEffect, useState, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { adminCall, loadBoard } from "../lib/api"
import { useSession } from "../lib/session"

type Tournament = { id: number; name: string; half_minutes: number; extra_minutes: number; rounds: number }
type Player = { id: number; name: string; shirt_number: number | null }
type Team = { id: number; name: string; players: Player[] }
type Desk = {
  tournament: Tournament
  teams: Team[]
  matches: Array<{ id: number; round: number; status: string; home: { name: string } | null; away: { name: string } | null }>
}

export function AdminPage() {
  const { isAdmin, ready, email } = useSession()
  const { id } = useParams()
  const tournamentId = id ? Number(id) : null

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
  if (tournamentId) return <DeskPage tournamentId={tournamentId} />
  return <CreateTournament />
}

function CreateTournament() {
  const navigate = useNavigate()
  const [name, setName] = useState("")
  const [halfMinutes, setHalfMinutes] = useState(45)
  const [extraMinutes, setExtraMinutes] = useState(0)
  const [rounds, setRounds] = useState(1)
  const [list, setList] = useState<Array<{ id: number; name: string }>>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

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
        extraMinutes,
        rounds,
      })
      navigate(`/admin/t/${body.tournament.id}`)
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
        <div className="split">
          <label>
            Half (min)
            <input type="number" min={1} max={45} value={halfMinutes} onChange={(event) => setHalfMinutes(Number(event.target.value))} />
          </label>
          <label>
            Extra (min)
            <input type="number" min={0} max={30} value={extraMinutes} onChange={(event) => setExtraMinutes(Number(event.target.value))} />
          </label>
          <label>
            Rounds
            <input type="number" min={1} max={8} value={rounds} onChange={(event) => setRounds(Number(event.target.value))} />
          </label>
        </div>
        <p className="muted">Rounds is how many times every team plays each other. Fixtures are built from the teams.</p>
        {error ? <p className="error">{error}</p> : null}
        <button className="whistle" type="submit" disabled={busy}>
          Create
        </button>
      </form>
      <h2>Open</h2>
      <div className="stack">
        {list.map((tournament) => (
          <Link key={tournament.id} className="card link-card" to={`/admin/t/${tournament.id}`}>
            <strong>{tournament.name}</strong>
          </Link>
        ))}
      </div>
    </section>
  )
}

function DeskPage({ tournamentId }: { tournamentId: number }) {
  const [desk, setDesk] = useState<Desk | null>(null)
  const [halfMinutes, setHalfMinutes] = useState(45)
  const [extraMinutes, setExtraMinutes] = useState(0)
  const [rounds, setRounds] = useState(1)
  const [teamName, setTeamName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function refresh() {
    const body = (await loadBoard(tournamentId)) as Desk
    setDesk(body)
    setHalfMinutes(body.tournament.half_minutes)
    setExtraMinutes(body.tournament.extra_minutes)
    setRounds(body.tournament.rounds)
  }

  useEffect(() => {
    refresh().catch((reason: Error) => setError(reason.message))
  }, [tournamentId])

  async function run(payload: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const result = await adminCall(payload)
      if (result.locked) setNote("A match has already started, so the sheet was left as it is.")
      else if (Array.isArray(result.fixtures)) setNote(`${result.fixtures.length} fixtures on the sheet.`)
      await refresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save")
    } finally {
      setBusy(false)
    }
  }

  if (!desk) return <p className="muted">Opening the desk…</p>

  return (
    <section>
      <p className="kicker">
        <Link to="/admin">Desk</Link>
        <Link to={`/t/${desk.tournament.id}`}>Viewer sheet</Link>
      </p>
      <h1>{desk.tournament.name}</h1>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          run({ action: "updateTournament", tournamentId, halfMinutes, extraMinutes, rounds })
        }}
      >
        <div className="split">
          <label>
            Half
            <input type="number" min={1} max={45} value={halfMinutes} onChange={(event) => setHalfMinutes(Number(event.target.value))} />
          </label>
          <label>
            Extra
            <input type="number" min={0} max={30} value={extraMinutes} onChange={(event) => setExtraMinutes(Number(event.target.value))} />
          </label>
          <label>
            Rounds
            <input type="number" min={1} max={8} value={rounds} onChange={(event) => setRounds(Number(event.target.value))} />
          </label>
        </div>
        <button className="whistle" type="submit" disabled={busy}>
          Save rounds
        </button>
      </form>
      {note ? <p className="ok">{note}</p> : null}
      {error ? <p className="error">{error}</p> : null}

      <h2>Teams</h2>
      <form
        className="form inline"
        onSubmit={(event) => {
          event.preventDefault()
          const name = teamName
          setTeamName("")
          run({ action: "createTeam", tournamentId, name })
        }}
      >
        <input
          placeholder="Team name"
          value={teamName}
          maxLength={60}
          required
          onChange={(event) => setTeamName(event.target.value)}
        />
        <button type="submit" disabled={busy}>
          Add
        </button>
      </form>
      {desk.teams.map((team) => (
        <TeamCard key={team.id} team={team} busy={busy} onRun={run} />
      ))}

      <h2>Sheet</h2>
      {desk.matches.length === 0 ? <p className="empty">Add at least two teams, then save the rounds.</p> : null}
      {desk.matches.map((match) => (
        <Link key={match.id} className="fixture" to={`/m/${match.id}`}>
          <span>{match.home?.name}</span>
          <strong>
            R{match.round}
            <small>{match.status.replaceAll("_", " ")}</small>
          </strong>
          <span>{match.away?.name}</span>
        </Link>
      ))}
    </section>
  )
}

function TeamCard({
  team,
  busy,
  onRun,
}: {
  team: Team
  busy: boolean
  onRun: (payload: Record<string, unknown>) => Promise<void>
}) {
  const [name, setName] = useState("")
  const [shirt, setShirt] = useState("")

  return (
    <article className="card">
      <header>
        <strong>{team.name}</strong>
        <button type="button" className="text" disabled={busy} onClick={() => onRun({ action: "deleteTeam", teamId: team.id })}>
          Remove
        </button>
      </header>
      <ul className="roster">
        {team.players.map((player) => (
          <li key={player.id}>
            <span>
              {player.shirt_number ? `${player.shirt_number} ` : ""}
              {player.name}
            </span>
            <button type="button" className="text" disabled={busy} onClick={() => onRun({ action: "deletePlayer", playerId: player.id })}>
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form
        className="form inline"
        onSubmit={(event) => {
          event.preventDefault()
          onRun({
            action: "createPlayer",
            teamId: team.id,
            name,
            shirtNumber: shirt === "" ? null : Number(shirt),
          })
          setName("")
          setShirt("")
        }}
      >
        <input placeholder="Player" value={name} required maxLength={60} onChange={(event) => setName(event.target.value)} />
        <input
          className="shirt"
          placeholder="#"
          inputMode="numeric"
          value={shirt}
          onChange={(event) => setShirt(event.target.value)}
        />
        <button type="submit" disabled={busy}>
          Add
        </button>
      </form>
    </article>
  )
}
