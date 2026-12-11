import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ConfirmDialog } from "../components/ConfirmDialog"
import { Loader } from "../components/Loader"
import { VectorMark } from "../components/VectorMark"
import { parseRosterCsv, uniqueTeamNames } from "../../shared/csv"
import { fixturePrompt } from "../../shared/fixtures"
import { adminCall, loadBoard } from "../lib/api"
import { useSession } from "../lib/session"

const CSV_TEMPLATE = `team,player,shirt
North End,Asha Rao,9
North End,Ben Cole,10
Harbour,Mia Santos,
`

type Tournament = {
  id: number
  name: string
  half_minutes: number
  rounds: number
  player_count?: number
  sub_count?: number
  extra_minutes?: number
  fixture_type?: string | null
}
type Player = { id: number; name: string; shirt_number: number | null }
type Team = { id: number; name: string; players: Player[] }
type Desk = {
  tournament: Tournament
  teams: Team[]
  matches: Array<{
    id: number
    round: number
    status: string
    stage?: string | null
    home_team_id?: number
    away_team_id?: number
    home: { id?: number; name: string } | null
    away: { id?: number; name: string } | null
  }>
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

function DeskPage({ tournamentId }: { tournamentId: number }) {
  const [desk, setDesk] = useState<Desk | null>(null)
  const [halfMinutes, setHalfMinutes] = useState(45)
  const [rounds, setRounds] = useState(1)
  const [playerCount, setPlayerCount] = useState(11)
  const [subCount, setSubCount] = useState(7)
  const [teamName, setTeamName] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingCsv, setPendingCsv] = useState<string | null>(null)
  const [csvCounts, setCsvCounts] = useState({ teams: 0, players: 0 })
  const [generateOpen, setGenerateOpen] = useState(false)

  async function refresh() {
    const body = (await loadBoard(tournamentId)) as Desk
    setDesk(body)
    setHalfMinutes(body.tournament.half_minutes)
    setRounds(body.tournament.rounds)
    setPlayerCount(body.tournament.player_count ?? 11)
    setSubCount(body.tournament.sub_count ?? 7)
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
      if (typeof result.players === "number") {
        const teams = typeof result.teams === "number" ? result.teams : 0
        const imported = `Imported ${result.players} player${result.players === 1 ? "" : "s"} on ${teams} team${teams === 1 ? "" : "s"}.`
        setNote(result.locked ? `${imported} A match has already started, so the sheet was left as it is.` : imported)
      } else if (result.locked) setNote("A match has already started, so the sheet was left as it is.")
      else if (Array.isArray(result.fixtures)) setNote(`${result.fixtures.length} fixtures on the sheet.`)
      await refresh()
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save")
      return false
    } finally {
      setBusy(false)
    }
  }

  async function onImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setError(null)
    setNote(null)
    let csv = ""
    try {
      csv = await file.text()
    } catch {
      setError("Could not read that file")
      return
    }
    const parsed = parseRosterCsv(csv)
    if ("error" in parsed) {
      setError(parsed.error)
      return
    }
    const named = uniqueTeamNames(parsed.rows)
    if ("error" in named) {
      setError(named.error)
      return
    }
    const clash = desk?.teams.find((team) => named.names.some((name) => name.toLowerCase() === team.name.toLowerCase()))
    if (clash) {
      setError(`${clash.name} is already in this tournament`)
      return
    }
    setCsvCounts({ teams: named.names.length, players: parsed.rows.length })
    setPendingCsv(csv)
  }

  function downloadTemplate() {
    const blob = new Blob([CSV_TEMPLATE], { type: "text/csv" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = "fulltime-teams.csv"
    link.click()
    URL.revokeObjectURL(url)
  }

  if (error && !desk) return <p className="error">{error}</p>
  if (!desk) return <Loader label="Opening the desk" />
  const prompt = fixturePrompt(desk.tournament.fixture_type, desk.teams.length, desk.matches)

  const starters = desk.tournament.player_count ?? 11
  const subs = desk.tournament.sub_count ?? 7
  const limit = starters + subs

  return (
    <section>
      <p className="kicker">
        <Link to="/admin">Desk</Link>
        <Link to={`/t/${desk.tournament.id}`}>Viewer sheet</Link>
      </p>
      <h1>{desk.tournament.name}</h1>
      <p className="muted">
        Roster limit {limit} ({starters} starting + {subs} subs). Extra time is set on the match.
      </p>
      <form
        className="form"
        onSubmit={(event) => {
          event.preventDefault()
          run({
            action: "updateTournament",
            tournamentId,
            halfMinutes,
            rounds,
            playerCount,
            subCount,
            extraMinutes: desk.tournament.extra_minutes ?? 0,
          })
        }}
      >
        <div className="pair">
          <label>
            Half
            <input type="number" min={1} max={45} step={1} value={halfMinutes} onChange={(event) => setHalfMinutes(Number(event.target.value))} />
          </label>
          <label>
            Rounds
            <input type="number" min={1} max={8} step={1} value={rounds} onChange={(event) => setRounds(Number(event.target.value))} />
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
        <button className="whistle" type="submit" disabled={busy}>
          Save
        </button>
      </form>
      {note ? <p className="ok">{note}</p> : null}
      {error ? <p className="error">{error}</p> : null}

      <h2>Teams</h2>
      <form
        className="form inline"
        onSubmit={(event) => {
          event.preventDefault()
          const name = teamName.trim().replace(/\s+/g, " ")
          if (desk.teams.some((team) => team.name.toLowerCase() === name.toLowerCase())) {
            setError("That team name is already in this tournament")
            return
          }
          setTeamName("")
          void run({ action: "createTeam", tournamentId, name })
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

      <h2>Import CSV</h2>
      <div className="form">
        <p className="muted">
          One file can hold many teams. The header row is required. The same team name groups those players onto one team. Shirt is optional, from 1 to 99, and unique on that team. A team that would pass the roster limit is rejected.
        </p>
        <pre className="csv">{CSV_TEMPLATE}</pre>
        <button type="button" className="secondary" onClick={downloadTemplate}>
          Download template
        </button>
        <label>
          CSV file
          <input type="file" accept=".csv,text/csv" disabled={busy} onChange={onImport} />
        </label>
      </div>

      {desk.teams.map((team) => (
        <TeamCard key={team.id} team={team} limit={limit} busy={busy} onRun={run} />
      ))}

      <h2>Sheet</h2>
      <button className="whistle" type="button" disabled={busy || !prompt.ready} onClick={() => setGenerateOpen(true)}>
        {prompt.confirm}
      </button>
      {!prompt.ready ? <p className="muted">{prompt.body}</p> : null}
      {desk.matches.length === 0 ? <p className="empty">Add at least two teams, then generate fixtures.</p> : null}
      {desk.matches.map((match) => (
        <Link key={match.id} className="fixture" to={`/m/${match.id}`}>
          <span className="side">
            <VectorMark kind="team" id={match.home?.id ?? match.home_team_id} name={match.home?.name ?? "Home"} size={28} />
            <span className="name">{match.home?.name ?? "Home"}</span>
          </span>
          <strong>
            R{match.round}
            <small>{match.status.replaceAll("_", " ")}</small>
          </strong>
          <span className="side away">
            <VectorMark kind="team" id={match.away?.id ?? match.away_team_id} name={match.away?.name ?? "Away"} size={28} />
            <span className="name">{match.away?.name ?? "Away"}</span>
          </span>
        </Link>
      ))}
      {pendingCsv ? (
        <ConfirmDialog
          title={`Load ${csvCounts.teams} teams and ${csvCounts.players} players?`}
          body="This adds those teams and players. Regenerate fixtures from Teams when the squads are in."
          confirmLabel="Load"
          busy={busy}
          danger={false}
          onCancel={() => {
            if (!busy) setPendingCsv(null)
          }}
          onConfirm={() => {
            const csv = pendingCsv
            setPendingCsv(null)
            void run({ action: "importTeams", tournamentId, csv })
          }}
        />
      ) : null}
      {generateOpen ? (
        <ConfirmDialog
          title={prompt.title}
          body={prompt.body}
          confirmLabel={prompt.confirm}
          busy={busy}
          danger={false}
          onCancel={() => {
            if (!busy) setGenerateOpen(false)
          }}
          onConfirm={() => {
            setGenerateOpen(false)
            void run({ action: "generateFixtures", tournamentId })
          }}
        />
      ) : null}
    </section>
  )
}

function TeamCard({
  team,
  limit,
  busy,
  onRun,
}: {
  team: Team
  limit: number
  busy: boolean
  onRun: (payload: Record<string, unknown>) => Promise<boolean>
}) {
  const [name, setName] = useState("")
  const [shirt, setShirt] = useState("")
  const [editing, setEditing] = useState<Player | null>(null)
  const [editName, setEditName] = useState("")
  const [editShirt, setEditShirt] = useState("")
  const [confirm, setConfirm] = useState<{ title: string; body: string; confirmLabel: string; payload: Record<string, unknown> } | null>(null)
  const full = team.players.length >= limit

  return (
    <article className="card">
      <header>
        <span className="who">
          <VectorMark kind="team" id={team.id} name={team.name} size={36} />
          <strong>{team.name}</strong>
        </span>
        <span>
          {team.players.length}/{limit}
        </span>
        <button
          type="button"
          className="text"
          disabled={busy}
          onClick={() =>
            setConfirm({
              title: `Remove ${team.name}?`,
              body: "This removes the team and every player on it. This cannot be undone.",
              confirmLabel: "Remove team",
              payload: { action: "deleteTeam", teamId: team.id },
            })
          }
        >
          Remove
        </button>
      </header>
      <ul className="roster">
        {team.players.map((player) => (
          <li key={player.id}>
            <span className="who">
              <VectorMark kind="player" id={player.id} name={player.name} size={26} />
              <span>
                {player.shirt_number ? `${player.shirt_number} ` : ""}
                {player.name}
              </span>
            </span>
            <span className="roster-actions">
              <button
                type="button"
                className="text"
                disabled={busy}
                onClick={() => {
                  setEditing(player)
                  setEditName(player.name)
                  setEditShirt(player.shirt_number == null ? "" : String(player.shirt_number))
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="text"
                disabled={busy}
                onClick={() =>
                  setConfirm({
                    title: `Remove ${player.name}?`,
                    body: `${player.name} will be taken off ${team.name}.`,
                    confirmLabel: "Remove player",
                    payload: { action: "deletePlayer", playerId: player.id },
                  })
                }
              >
                Remove
              </button>
            </span>
          </li>
        ))}
      </ul>
      {editing ? (
        <form
          className="form inline"
          onSubmit={(event) => {
            event.preventDefault()
            onRun({
              action: "updatePlayer",
              playerId: editing.id,
              name: editName,
              shirtNumber: editShirt === "" ? null : Number(editShirt),
            }).then((saved) => {
              if (saved) setEditing(null)
            })
          }}
        >
          <input placeholder="Player" value={editName} required maxLength={60} onChange={(event) => setEditName(event.target.value)} />
          <input
            className="shirt"
            placeholder="#"
            inputMode="numeric"
            aria-label="Shirt number"
            value={editShirt}
            onChange={(event) => setEditShirt(event.target.value)}
          />
          <button type="submit" disabled={busy}>
            Save
          </button>
          <button type="button" className="text" disabled={busy} onClick={() => setEditing(null)}>
            Cancel
          </button>
        </form>
      ) : null}
      {full ? <p className="muted">Roster is full ({limit}).</p> : null}
      <form
        className="form inline"
        onSubmit={(event) => {
          event.preventDefault()
          if (full) return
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
        <button type="submit" disabled={busy || full}>
          Add
        </button>
      </form>
      {confirm ? (
        <ConfirmDialog
          title={confirm.title}
          body={confirm.body}
          confirmLabel={confirm.confirmLabel}
          busy={busy}
          onCancel={() => {
            if (!busy) setConfirm(null)
          }}
          onConfirm={async () => {
            await onRun(confirm.payload)
            setConfirm(null)
          }}
        />
      ) : null}
    </article>
  )
}
