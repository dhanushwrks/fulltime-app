import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ConfirmDialog } from "../components/ConfirmDialog"
import { Loader } from "../components/Loader"
import { Console } from "../components/Console"
import { TeamBadge } from "../components/TeamBadge"
import { adminCall, loadBoard } from "../lib/api"
import { teamColor } from "../lib/badge"
import { liveClock } from "../lib/clock"
import { useSession } from "../lib/session"
import { goldenBoot, goalDifference, standings } from "../lib/table"
import { useTheme } from "../lib/theme"
import { supabase } from "../lib/supabase"
import { parseRosterCsv, uniqueTeamNames } from "../../shared/csv"
import { isLive, orderSquad } from "../../shared/match"

const CSV_TEMPLATE = `team,player,shirt
North End,Asha Rao,9
North End,Ben Cole,10
Harbour,Mia Santos,
`

type Player = { id: number; name: string; shirt_number: number | null; team_id: number }
type Team = { id: number; name: string; players: Player[] }
type MatchRow = {
  id: number
  round: number
  status: string
  extra_minutes?: number
  phase_started_at?: string | null
  paused_at?: string | null
  home_team_id: number
  away_team_id: number
  home: { id?: number; name: string } | null
  away: { id?: number; name: string } | null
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
type Board = {
  tournament: {
    id: number
    name: string
    rounds: number
    half_minutes?: number
    player_count?: number
    sub_count?: number
  }
  teams: Team[]
  matches: MatchRow[]
  events: EventRow[]
  cards: Array<{ playerId: number; name: string; team: string; yellow: number; red: number }>
}

export function TournamentPage() {
  const { id, panel } = useParams()
  const tournamentId = Number(id)
  const section = panel === "table" || panel === "teams" ? panel : panel === "settings" ? undefined : "matches"
  const [board, setBoard] = useState<Board | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!Number.isInteger(tournamentId)) return
    let stop = false
    const refresh = () =>
      loadBoard(tournamentId)
        .then((body) => {
          if (!stop) {
            setBoard(body as Board)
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
      .on("postgres_changes", { event: "*", schema: "public", table: "teams" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "players" }, refresh)
      .subscribe()
    return () => {
      stop = true
      window.clearInterval(timer)
      supabase.removeChannel(channel)
    }
  }, [tournamentId])

  const ticking = Boolean(board?.matches.some((match) => isLive(match.status)))
  useEffect(() => {
    if (!ticking) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [ticking])

  if (!Number.isInteger(tournamentId)) return <p className="error pad">Unknown tournament</p>
  const title = board?.tournament.name ?? "Fulltime"
  return (
    <Console title={title} tournamentId={tournamentId} section={section}>
      {error && !board ? <p className="error inset">{error}</p> : null}
      {!board && !error ? <Loader label="Loading tournament" /> : null}
      {board && panel === "table" ? <TablePanel board={board} /> : null}
      {board && panel === "teams" ? (
        <TeamsPanel
          board={board}
          onSaved={() => loadBoard(tournamentId).then((body) => setBoard(body as Board))}
        />
      ) : null}
      {board && panel === "settings" ? <SettingsPanel board={board} onSaved={(next) => setBoard(next)} /> : null}
      {board && panel !== "table" && panel !== "teams" && panel !== "settings" ? (
        <MatchesPanel board={board} now={now} banner={error} />
      ) : null}
    </Console>
  )
}

function MatchesPanel({ board, now, banner }: { board: Board; now: number; banner: string | null }) {
  const navigate = useNavigate()
  const { isAdmin } = useSession()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingKick, setPendingKick] = useState<number | null>(null)
  const names = new Map(board.teams.flatMap((team) => team.players.map((player) => [player.id, player.name])))
  const half = board.tournament.half_minutes ?? 45

  async function kick(matchId: number) {
    setBusy(true)
    setError(null)
    try {
      await adminCall({ action: "whistle", matchId })
      navigate(`/m/${matchId}`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not kick off")
      setPendingKick(null)
      setBusy(false)
    }
  }

  if (board.matches.length === 0) {
    return <p className="empty inset">Generate fixtures from Teams once two teams are in.</p>
  }

  return (
    <div className="panel">
      {banner ? <p className="error inset">{banner}</p> : null}
      {busy ? <Loader label="Saving" compact /> : null}
      {error ? <p className="error inset">{error}</p> : null}
      {board.matches.map((match, index) => {
        const live = isLive(match.status)
        const finished = match.status === "finished"
        const upcoming = match.status === "scheduled"
        const clock = liveClock(match.status, match.phase_started_at, half, match.extra_minutes ?? 0, match.paused_at, now)
        const goals = board.events
          .filter((event) => event.match_id === match.id && event.kind === "goal")
          .sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0) || a.id - b.id)
        const home = match.home?.name ?? "Home"
        const away = match.away?.name ?? "Away"
        return (
          <article key={match.id} className={live ? "match-card is-live" : "match-card"}>
            <div className="match-top">
              <p>Match #{index + 1} • Group stage</p>
              {finished ? <span className="status full">Full time</span> : null}
              {live ? <span className="status live">Live{clock ? ` • ${clock}` : ""}</span> : null}
              {upcoming ? <span className="status up">Upcoming</span> : null}
              {!finished && !live && !upcoming ? (
                <span className="status full">{match.status === "abandoned" ? "Abandoned" : match.status}</span>
              ) : null}
            </div>
            <div className="match-sides">
              <span className="side">
                <TeamBadge name={home} />
                <strong>{home}</strong>
              </span>
              <span className="score-pill">{upcoming ? "VS" : `${match.score.home} - ${match.score.away}`}</span>
              <span className="side away">
                <strong>{away}</strong>
                <TeamBadge name={away} />
              </span>
            </div>
            {goals.length > 0 ? (
              <div className="scorers">
                {goals.map((goal) => (
                  <span key={goal.id} className="scorer">
                    <BallIcon />
                    {names.get(goal.player_id) ?? "Player"}
                    {goal.minute == null ? "" : ` ${goal.minute}'`}
                  </span>
                ))}
              </div>
            ) : null}
            {upcoming && isAdmin ? (
              <>
                <Link className="sheet-btn" to={`/m/${match.id}`}>
                  Line up the sides
                </Link>
                <button className="go-btn" type="button" disabled={busy} onClick={() => setPendingKick(match.id)}>
                  Kick Off Match
                </button>
              </>
            ) : null}
            {upcoming && !isAdmin ? (
              <Link className="sheet-btn" to={`/m/${match.id}`}>
                View Match
              </Link>
            ) : null}
            {live ? (
              <Link className="go-btn" to={`/m/${match.id}`}>
                {isAdmin ? "Resume Live Match" : "View Live Match"}
              </Link>
            ) : null}
            {finished || (!live && !upcoming) ? (
              <Link className="sheet-btn" to={`/m/${match.id}`}>
                {isAdmin && finished ? "View / Edit Match Sheet" : "View Match Sheet"}
              </Link>
            ) : null}
          </article>
        )
      })}
      {pendingKick != null ? (
        <ConfirmDialog
          title="Kick off this match?"
          body="The clock starts. Open the match first if a side still needs naming. An open side starts from the lowest shirt numbers."
          confirmLabel="Kick off"
          busy={busy}
          danger={false}
          onCancel={() => {
            if (!busy) setPendingKick(null)
          }}
          onConfirm={() => {
            const matchId = pendingKick
            void kick(matchId)
          }}
        />
      ) : null}
    </div>
  )
}

function TablePanel({ board }: { board: Board }) {
  const table = standings(board.teams, board.matches)
  const boot = goldenBoot(board.teams, board.events)
  return (
    <div className="panel">
      <section className="table-card" aria-label="Standings">
        <div className="stand-head">
          <span />
          <span />
          <span>Team</span>
          <span>P</span>
          <span>W</span>
          <span>D</span>
          <span>L</span>
          <span>GD</span>
          <span>Pts</span>
        </div>
        {table.map((row, index) => (
          <div key={row.id} className="stand-row">
            {index === 0 ? <span className="rank-one">{index + 1}</span> : <span className="rank">{index + 1}</span>}
            <span className="dot" style={{ background: teamColor(row.name) }} />
            <strong>{row.name}</strong>
            <span className="num">{row.played}</span>
            <span className={row.won > 0 ? "num good" : "num nil"}>{row.won}</span>
            <span className="num nil">{row.drawn}</span>
            <span className={row.lost > 0 ? "num bad" : "num nil"}>{row.lost}</span>
            <span className={row.gd > 0 ? "num good" : row.gd < 0 ? "num bad" : "num nil"}>{goalDifference(row.gd)}</span>
            <span className="num pts">{row.points}</span>
          </div>
        ))}
        {table.length === 0 ? <p className="empty">No teams yet.</p> : null}
      </section>

      <section className="stat-card" aria-label="Golden boot">
        <header className="stat-head boot">
          <BallIcon />
          <strong>Golden boot</strong>
          <span>Goals (Assists)</span>
        </header>
        {boot.length === 0 ? <p className="empty flat">No goals yet.</p> : null}
        <ol className="stat-list">
          {boot.map((row, index) => (
            <li key={row.playerId}>
              <em className={index === 0 ? "boot-rank lead" : "boot-rank"}>{index + 1}</em>
              <span>
                <strong>{row.name}</strong>
                <small>{row.team}</small>
              </span>
              <b>
                {row.goals} <i>({row.assists}A)</i>
              </b>
            </li>
          ))}
        </ol>
      </section>

      <section className="stat-card" aria-label="Discipline">
        <header className="stat-head discipline">
          <span className="card-mark" aria-hidden="true" />
          <strong>Discipline</strong>
          <span>YC / RC</span>
        </header>
        {board.cards.length === 0 ? <p className="empty flat">No cards yet.</p> : null}
        <ol className="stat-list plain">
          {board.cards.map((row) => (
            <li key={row.playerId}>
              <span>
                <strong>{row.name}</strong>
                <small>{row.team}</small>
              </span>
              <b className="cards">
                <i className="yc">{row.yellow}</i>
                <span>/</span>
                <i className="rc">{row.red}</i>
              </b>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}

type Confirm = { title: string; body: string; confirmLabel: string; danger?: boolean; payload: Record<string, unknown> }

function TeamsPanel({ board, onSaved }: { board: Board; onSaved: () => Promise<unknown> }) {
  const { isAdmin } = useSession()
  const [editing, setEditing] = useState<number | null>(null)
  const [playerEdit, setPlayerEdit] = useState<Player | null>(null)
  const [teamName, setTeamName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  async function run(payload: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    try {
      await adminCall(payload)
      await onSaved()
      if (payload.action === "updatePlayer") setPlayerEdit(null)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save")
      return false
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel">
      {busy ? <Loader label="Saving" compact /> : null}
      {error ? <p className="error inset">{error}</p> : null}
      {board.teams.length === 0 ? <p className="empty inset">No teams yet.</p> : null}
      {board.teams.map((team) => (
        <article key={team.id} className="team-card">
          <header>
            <TeamBadge name={team.name} size={52} />
            <div className="team-id">
              <strong>{team.name}</strong>
              <p>
                {team.players.length} Player{team.players.length === 1 ? "" : "s"}
              </p>
            </div>
            {isAdmin ? (
              <div className="team-actions">
                <button
                  type="button"
                  className="edit-btn"
                  aria-pressed={editing === team.id}
                  onClick={() => setEditing(editing === team.id ? null : team.id)}
                >
                  <PencilIcon />
                  Edit
                </button>
                <button
                  type="button"
                  className="trash-btn"
                  aria-label={`Remove ${team.name}`}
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
                  <TrashIcon />
                </button>
              </div>
            ) : null}
          </header>
          <div className="chips">
            {orderSquad(team.players).map((player) => (
              <span key={player.id} className="chip">
                {player.shirt_number != null ? <b>#{player.shirt_number}</b> : null}
                {player.name}
                {isAdmin && editing === team.id ? (
                  <>
                    <button
                      type="button"
                      className="chip-edit"
                      disabled={busy}
                      aria-label={`Edit ${player.name}`}
                      onClick={() => setPlayerEdit(player)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="chip-x"
                      disabled={busy}
                      aria-label={`Remove ${player.name}`}
                      onClick={() =>
                        setConfirm({
                          title: `Remove ${player.name}?`,
                          body: `${player.name} will be taken off ${team.name}.`,
                          confirmLabel: "Remove player",
                          payload: { action: "deletePlayer", playerId: player.id },
                        })
                      }
                    >
                      ×
                    </button>
                  </>
                ) : null}
              </span>
            ))}
          </div>
          {isAdmin && editing === team.id && playerEdit?.team_id === team.id ? (
            <PlayerForm
              key={playerEdit.id}
              busy={busy}
              initialName={playerEdit.name}
              initialShirt={playerEdit.shirt_number}
              submitLabel="Save player"
              onAdd={(name, shirtNumber) =>
                run({ action: "updatePlayer", playerId: playerEdit.id, name, shirtNumber })
              }
              onCancel={() => setPlayerEdit(null)}
            />
          ) : null}
          {isAdmin && editing === team.id ? (
            <PlayerForm busy={busy} onAdd={(name, shirtNumber) => run({ action: "createPlayer", teamId: team.id, name, shirtNumber })} />
          ) : null}
        </article>
      ))}
      {isAdmin ? (
        <form
          className="team-card add-team"
          onSubmit={(event) => {
            event.preventDefault()
            const name = teamName.trim().replace(/\s+/g, " ")
            if (board.teams.some((team) => team.name.toLowerCase() === name.toLowerCase())) {
              setError("That team name is already in this tournament")
              return
            }
            setTeamName("")
            void run({ action: "createTeam", tournamentId: board.tournament.id, name })
          }}
        >
          <label>
            Add a team
            <input value={teamName} required maxLength={60} placeholder="Team name" onChange={(event) => setTeamName(event.target.value)} />
          </label>
          <button className="go-btn" type="submit" disabled={busy}>
            Add team
          </button>
        </form>
      ) : null}
      {isAdmin && board.teams.length >= 2 ? (
        <div className="inset">
        <button
          className="go-btn"
          type="button"
          disabled={busy}
          onClick={() =>
            setConfirm({
              title: "Generate fixtures?",
              body: `This replaces every scheduled match with a round robin for ${board.teams.length} teams. It will not run once a match has started.`,
              confirmLabel: "Generate fixtures",
              danger: false,
              payload: { action: "generateFixtures", tournamentId: board.tournament.id },
            })
          }
        >
          Generate fixtures
        </button>
        </div>
      ) : null}
      {confirm ? (
        <ConfirmDialog
          title={confirm.title}
          body={confirm.body}
          confirmLabel={confirm.confirmLabel}
          busy={busy}
          danger={confirm.danger !== false}
          onCancel={() => {
            if (!busy) setConfirm(null)
          }}
          onConfirm={async () => {
            await run(confirm.payload)
            setConfirm(null)
          }}
        />
      ) : null}
    </div>
  )
}

function PlayerForm({
  busy,
  onAdd,
  initialName = "",
  initialShirt = null,
  submitLabel = "Add",
  onCancel,
}: {
  busy: boolean
  onAdd: (name: string, shirtNumber: number | null) => void
  initialName?: string
  initialShirt?: number | null
  submitLabel?: string
  onCancel?: () => void
}) {
  const [name, setName] = useState(initialName)
  const [shirt, setShirt] = useState(initialShirt == null ? "" : String(initialShirt))
  return (
    <form
      className="form player-add"
      onSubmit={(event) => {
        event.preventDefault()
        onAdd(name, shirt === "" ? null : Number(shirt))
        if (submitLabel === "Add") {
          setName("")
          setShirt("")
        }
      }}
    >
      <input placeholder="Player" value={name} required maxLength={60} onChange={(event) => setName(event.target.value)} />
      <input className="shirt" placeholder="#" inputMode="numeric" aria-label="Shirt number" value={shirt} onChange={(event) => setShirt(event.target.value)} />
      <button type="submit" disabled={busy}>
        {submitLabel}
      </button>
      {onCancel ? (
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      ) : null}
    </form>
  )
}

function SettingsPanel({ board, onSaved }: { board: Board; onSaved: (board: Board) => void }) {
  const { isAdmin, email } = useSession()
  const { theme, toggle } = useTheme()
  const nextTheme = theme === "light" ? "dark" : "light"
  const [halfMinutes, setHalfMinutes] = useState(board.tournament.half_minutes ?? 45)
  const [rounds, setRounds] = useState(board.tournament.rounds ?? 1)
  const [playerCount, setPlayerCount] = useState(board.tournament.player_count ?? 11)
  const [subCount, setSubCount] = useState(board.tournament.sub_count ?? 7)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [pendingCsv, setPendingCsv] = useState<string | null>(null)
  const [csvCounts, setCsvCounts] = useState({ teams: 0, players: 0 })
  const roster = playerCount + subCount

  useEffect(() => {
    setHalfMinutes(board.tournament.half_minutes ?? 45)
    setRounds(board.tournament.rounds ?? 1)
    setPlayerCount(board.tournament.player_count ?? 11)
    setSubCount(board.tournament.sub_count ?? 7)
  }, [board.tournament.half_minutes, board.tournament.rounds, board.tournament.player_count, board.tournament.sub_count])

  async function refresh(message: string | null) {
    const next = (await loadBoard(board.tournament.id)) as Board
    onSaved(next)
    setNote(message)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const result = await adminCall({
        action: "updateTournament",
        tournamentId: board.tournament.id,
        halfMinutes,
        rounds,
        playerCount,
        subCount,
      })
      await refresh(result.locked ? "A match has already started, so the rounds were left as they are." : "Saved.")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save")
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
    const clash = board.teams.find((team) => named.names.some((name) => name.toLowerCase() === team.name.toLowerCase()))
    if (clash) {
      setError(`${clash.name} is already in this tournament`)
      return
    }
    setCsvCounts({ teams: named.names.length, players: parsed.rows.length })
    setPendingCsv(csv)
  }

  async function loadCsv() {
    if (!pendingCsv) return
    setBusy(true)
    setError(null)
    setNote(null)
    try {
      const result = await adminCall({ action: "importTeams", tournamentId: board.tournament.id, csv: pendingCsv })
      const players = typeof result.players === "number" ? result.players : 0
      const teams = typeof result.teams === "number" ? result.teams : 0
      setPendingCsv(null)
      await refresh(`Imported ${players} player${players === 1 ? "" : "s"} on ${teams} team${teams === 1 ? "" : "s"}.`)
    } catch (reason) {
      setPendingCsv(null)
      setError(reason instanceof Error ? reason.message : "Could not import")
    } finally {
      setBusy(false)
    }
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

  return (
    <div className="panel settings">
      <section className="team-card">
        <h2>Appearance</h2>
        <button type="button" className="secondary" aria-pressed={theme === "light"} onClick={toggle}>
          Switch to {nextTheme}
        </button>
      </section>
      <section className="team-card">
        <h2>Account</h2>
        <p className="muted">{email ? email : "Viewers can read every score without an account."}</p>
        <Link className="sheet-btn" to="/account">
          {email ? "Account" : "Sign in"}
        </Link>
      </section>
      {isAdmin ? (
        <>
          <form className="team-card form" onSubmit={save}>
            <h2>Squad and rounds</h2>
            <p className="muted">
              Each team can list {roster} players ({playerCount} starting and {subCount} subs). Extra time is set on the match sheet. 0 means none. Fixtures update when you generate them on Teams.
            </p>
            <div className="pair">
              <label>
                Half (min)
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
            <button className="go-btn" type="submit" disabled={busy}>
              Save
            </button>
          </form>
          <section className="team-card">
            <h2>Import CSV</h2>
            <p className="muted">One file can hold many teams. The header row is team, player, shirt. Shirt is optional, from 1 to 99.</p>
            <pre className="csv">{CSV_TEMPLATE}</pre>
            <button type="button" className="secondary" onClick={downloadTemplate}>
              Download template
            </button>
            <label className="file">
              CSV file
              <input type="file" accept=".csv,text/csv" disabled={busy} onChange={onImport} />
            </label>
          </section>
          <p className="inset">
            <Link to={`/admin/t/${board.tournament.id}`}>Open the full desk</Link>
          </p>
        </>
      ) : (
        <p className="empty inset">Match controls, team edits, and the desk stay with an admin. Scores on this page are public.</p>
      )}
      {busy ? <Loader label="Saving" compact /> : null}
      {note ? <p className="ok inset">{note}</p> : null}
      {error ? <p className="error inset">{error}</p> : null}
      {pendingCsv ? (
        <ConfirmDialog
          title={`Load ${csvCounts.teams} teams and ${csvCounts.players} players?`}
          body="This adds those teams and players. Generate fixtures from Teams when the squads are in."
          confirmLabel="Load"
          busy={busy}
          danger={false}
          onCancel={() => {
            if (!busy) setPendingCsv(null)
          }}
          onConfirm={() => {
            void loadCsv()
          }}
        />
      ) : null}
    </div>
  )
}

function BallIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M12 6.2 13.8 9h2.6L14.8 11l1 2.8H12l-1-2.8L9.6 9h2.6z" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M4 16.5V20h3.5L18 9.5 14.5 6 4 16.5z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M8 7h8M9.5 7V5.5h5V7M9 7l.6 12h4.8L15 7" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
