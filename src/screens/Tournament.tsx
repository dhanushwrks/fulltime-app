import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ConfirmDialog } from "../components/ConfirmDialog"
import { Loader, Spinner } from "../components/Loader"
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
import { fixturePrompt } from "../../shared/fixtures"
import { formatClock, isLive, orderSquad, tournamentStatus } from "../../shared/match"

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
  played_seconds?: number | null
  half_seconds?: number | null
  full_seconds?: number | null
  first_added?: number | null
  second_added?: number | null
  first_added_at?: number | null
  second_added_at?: number | null
  phase_started_at?: string | null
  paused_at?: string | null
  home_team_id: number
  away_team_id: number
  stage?: string | null
  kickoff_at?: string | null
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
  clock_seconds?: number | null
  assist_player_id?: number | null
}
type Board = {
  tournament: {
    id: number
    name: string
    rounds: number
    half_minutes?: number
    player_count?: number
    sub_count?: number
    location?: string | null
    start_date?: string | null
    fixture_type?: string | null
  }
  teams: Team[]
  matches: MatchRow[]
  events: EventRow[]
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
  const phase = board ? tournamentStatus(board.matches) : null
  const subtitle = phase === "inprogress" ? "In progress" : phase === "completed" ? "Completed" : phase === "upcoming" ? "Upcoming" : undefined
  return (
    <Console title={title} tournamentId={tournamentId} section={section} subtitle={subtitle}>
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
        <MatchesPanel
          board={board}
          now={now}
          banner={error}
          onChanged={() => loadBoard(tournamentId).then((body) => setBoard(body as Board))}
        />
      ) : null}
    </Console>
  )
}

function MatchesPanel({
  board,
  now,
  banner,
  onChanged,
}: {
  board: Board
  now: number
  banner: string | null
  onChanged: () => Promise<unknown>
}) {
  const navigate = useNavigate()
  const { isAdmin } = useSession()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingKick, setPendingKick] = useState<number | null>(null)
  const [pendingCancel, setPendingCancel] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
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

  const canAdd = isAdmin && board.teams.length >= 2

  return (
    <div className={canAdd ? "panel has-add" : "panel"}>
      {banner ? <p className="error inset">{banner}</p> : null}
      {busy && !creating ? <Loader label="Saving" compact /> : null}
      {error && !creating ? <p className="error inset">{error}</p> : null}
      {board.matches.length === 0 ? <p className="empty inset">No fixtures yet. Add a match, or generate them from Teams.</p> : null}
      {board.matches.map((match) => {
        const live = isLive(match.status)
        const finished = match.status === "finished"
        const upcoming = match.status === "scheduled"
        const played = "played_seconds" in match ? (match.played_seconds ?? 0) : null
        const clock = liveClock(match.status, match.phase_started_at, half, match.extra_minutes ?? 0, match.paused_at, now, played)
        const stoppage =
          match.status === "first_half" || match.status === "halftime"
            ? (match.first_added ?? 0)
            : match.status === "second_half" || match.status === "finished"
              ? (match.second_added ?? 0)
              : 0
        const clockText = clock ? (stoppage > 0 ? `${clock} +${stoppage}` : clock) : ""
        const goals = board.events
          .filter((event) => event.match_id === match.id && event.kind === "goal")
          .sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0) || a.id - b.id)
        const home = match.home?.name ?? "Home"
        const away = match.away?.name ?? "Away"
        const halfStamp = typeof match.half_seconds === "number" ? match.half_seconds : null
        const fullStamp =
          typeof match.full_seconds === "number"
            ? match.full_seconds
            : finished && (match.played_seconds ?? 0) > 0
              ? (match.played_seconds ?? null)
              : null
        return (
          <article key={match.id} className={live ? "match-card is-live" : "match-card"}>
            <div className="match-top">
              <p>{matchLabel(match, board.matches, board.tournament.fixture_type)}</p>
              {finished ? <span className="status full">Full time{clockText ? ` • ${clockText}` : ""}</span> : null}
              {live ? <span className="status live">Live{clockText ? ` • ${clockText}` : ""}</span> : null}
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
                    {goal.assist_player_id ? `, assist ${names.get(goal.assist_player_id) ?? "Player"}` : ""}
                    {goal.clock_seconds == null && goal.minute == null ? "" : ` ${formatClock(goal.clock_seconds ?? (goal.minute ?? 0) * 60)}`}
                  </span>
                ))}
              </div>
            ) : null}
            {halfStamp != null || fullStamp != null ? (
              <p className="result-time">
                {halfStamp != null ? `Half time ${formatClock(halfStamp)}` : ""}
                {halfStamp != null && fullStamp != null ? " · " : ""}
                {fullStamp != null ? `Full time ${formatClock(fullStamp)}` : ""}
              </p>
            ) : null}
            {upcoming && isAdmin ? (
              <>
                <Link className="sheet-btn" to={`/m/${match.id}`}>
                  Line up the sides
                </Link>
                <button className="go-btn" type="button" disabled={busy} onClick={() => setPendingKick(match.id)}>
                  Kick Off Match
                </button>
                <button className="ghost wide" type="button" disabled={busy} onClick={() => setPendingCancel(match.id)}>
                  Cancel match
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
      {pendingCancel != null ? (
        <ConfirmDialog
          title="Cancel this match?"
          body="It leaves the fixture list. This is only for a match that has not started."
          confirmLabel="Cancel match"
          busy={busy}
          onCancel={() => {
            if (!busy) setPendingCancel(null)
          }}
          onConfirm={() => {
            const matchId = pendingCancel
            setBusy(true)
            setError(null)
            void adminCall({ action: "cancelMatch", matchId })
              .then(() => onChanged())
              .then(() => setPendingCancel(null))
              .catch((reason: unknown) => {
                setError(reason instanceof Error ? reason.message : "Could not cancel the match")
                setPendingCancel(null)
              })
              .finally(() => setBusy(false))
          }}
        />
      ) : null}
      {canAdd ? (
        <div className="fixture-add">
          <button className="go-btn" type="button" disabled={busy} onClick={() => { setError(null); setCreating(true) }}>
            Add match
          </button>
        </div>
      ) : null}
      {creating ? (
        <CreateMatchDialog
          teams={board.teams}
          fixtureType={board.tournament.fixture_type}
          busy={busy}
          error={error}
          onCancel={() => {
            if (!busy) {
              setError(null)
              setCreating(false)
            }
          }}
          onCreate={(payload) => {
            setBusy(true)
            setError(null)
            void adminCall({ action: "createMatch", tournamentId: board.tournament.id, ...payload })
              .then(() => onChanged())
              .then(() => setCreating(false))
              .catch((reason: unknown) => {
                setError(reason instanceof Error ? reason.message : "Could not add the match")
              })
              .finally(() => setBusy(false))
          }}
        />
      ) : null}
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

function savedFixtureType(value: string | null | undefined) {
  if (value === "knockout" || value === "pools") return value
  return "round_robin"
}

function kickoffText(value: string | null | undefined) {
  if (!value) return null
  const stamp = new Date(value)
  if (Number.isNaN(stamp.getTime())) return null
  return stamp.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Calcutta" })
}

function matchLabel(match: MatchRow, matches: MatchRow[], fixtureType: string | null | undefined) {
  const time = kickoffText(match.kickoff_at)
  if (match.stage === "pool_a") return time ? `Pool A · ${time}` : `Pool A · Round ${match.round}`
  if (match.stage === "pool_b") return time ? `Pool B · ${time}` : `Pool B · Round ${match.round}`
  if (match.stage === "semi") return time ? `Semi-final · ${time}` : "Semi-final"
  if (match.stage === "final") return time ? `Final · ${time}` : "Final"
  if (match.stage === "knockout" || fixtureType === "knockout") {
    const count = matches.filter((item) => item.round === match.round && (item.stage === "knockout" || !item.stage)).length
    const label = count === 1 ? "Final" : count === 2 ? "Semi-final" : count === 4 ? "Quarter-final" : count > 1 ? `Round of ${count * 2}` : `Round ${match.round}`
    return time ? `${label} · ${time}` : label
  }
  const label = `Round ${match.round}`
  return time ? `${label} · ${time}` : label
}

function CreateMatchDialog({
  teams,
  fixtureType,
  busy,
  error: saveError,
  onCancel,
  onCreate,
}: {
  teams: Team[]
  fixtureType: string | null | undefined
  busy: boolean
  error: string | null
  onCancel: () => void
  onCreate: (payload: { homeTeamId: number; awayTeamId: number; stage: string | null; kickoffAt: string | null }) => void
}) {
  const [homeId, setHomeId] = useState("")
  const [awayId, setAwayId] = useState("")
  const [stage, setStage] = useState(fixtureType === "pools" ? "pool_a" : "")
  const [kickoff, setKickoff] = useState("")
  const [error, setError] = useState<string | null>(null)
  const titleId = "create-match-title"
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onCancel])
  return (
    <div className="dialog-back" role="presentation" onClick={() => { if (!busy) onCancel() }}>
      <form
        className="dialog add-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          const homeTeamId = Number(homeId)
          const awayTeamId = Number(awayId)
          if (!Number.isInteger(homeTeamId) || !Number.isInteger(awayTeamId)) {
            setError("Pick both teams")
            return
          }
          if (homeTeamId === awayTeamId) {
            setError("A match needs two different teams")
            return
          }
          const kickoffAt = kickoff ? new Date(kickoff).toISOString() : null
          if (kickoff && Number.isNaN(Date.parse(kickoffAt ?? ""))) {
            setError("Check the kickoff time")
            return
          }
          setError(null)
          onCreate({ homeTeamId, awayTeamId, stage: stage || null, kickoffAt })
        }}
      >
        <h2 id={titleId}>Add match</h2>
        <label className="stack-label">
          Home
          <select value={homeId} onChange={(event) => setHomeId(event.target.value)}>
            <option value="">Choose a team</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>{team.name}</option>
            ))}
          </select>
        </label>
        <label className="stack-label">
          Away
          <select value={awayId} onChange={(event) => setAwayId(event.target.value)}>
            <option value="">Choose a team</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>{team.name}</option>
            ))}
          </select>
        </label>
        <label className="stack-label">
          Round
          <select value={stage} onChange={(event) => setStage(event.target.value)}>
            <option value="">League match</option>
            <option value="pool_a">Pool A</option>
            <option value="pool_b">Pool B</option>
            <option value="semi">Semi-final</option>
            <option value="final">Final</option>
            <option value="knockout">Knockout</option>
          </select>
        </label>
        <label className="stack-label">
          Kickoff
          <input type="datetime-local" value={kickoff} onChange={(event) => setKickoff(event.target.value)} />
        </label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        {saveError ? <p className="error" role="alert">{saveError}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="submit" className="go-btn" disabled={busy}>{busy ? "Saving" : "Add match"}</button>
        </div>
      </form>
    </div>
  )
}

function StandingsCard({ title, rows, markTop }: { title: string; rows: ReturnType<typeof standings>; markTop?: boolean }) {
  return (
    <section className="table-card" aria-label={title}>
      <h2>{title}</h2>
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
      {rows.map((row, index) => (
        <div key={row.id} className={markTop && index < 2 ? "stand-row qualifies" : "stand-row"}>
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
      {rows.length === 0 ? <p className="empty">No teams yet.</p> : null}
      {markTop ? <p className="muted">Top 2 reach the semis.</p> : null}
    </section>
  )
}

function poolRows(board: Board, stage: "pool_a" | "pool_b") {
  const played = board.matches.filter((match) => match.stage === stage)
  const ids = new Set(played.flatMap((match) => [match.home_team_id, match.away_team_id]))
  return standings(
    board.teams.filter((team) => ids.has(team.id)),
    played,
  )
}

function TablePanel({ board }: { board: Board }) {
  const pooled = board.matches.some((match) => match.stage === "pool_a" || match.stage === "pool_b")
  const table = standings(board.teams, board.matches)
  const boot = goldenBoot(board.teams, board.events)
    .filter((row) => row.goals > 0)
    .slice(0, 3)
  return (
    <div className="panel">
      {pooled ? (
        <>
          <StandingsCard title="Pool A" rows={poolRows(board, "pool_a")} markTop />
          <StandingsCard title="Pool B" rows={poolRows(board, "pool_b")} markTop />
        </>
      ) : (
        <StandingsCard title="Table" rows={table} />
      )}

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
    </div>
  )
}

type Confirm = { title: string; body: string; confirmLabel: string; danger?: boolean; payload: Record<string, unknown> }

function TeamsPanel({ board, onSaved }: { board: Board; onSaved: () => Promise<unknown> }) {
  const { isAdmin } = useSession()
  const [openId, setOpenId] = useState<number | null>(null)
  const [edit, setEdit] = useState<{ kind: "team"; teamId: number } | { kind: "player"; player: Player } | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  async function run(payload: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    try {
      await adminCall(payload)
      await onSaved()
      if (payload.action === "updatePlayer" || payload.action === "updateTeam") setEdit(null)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save")
      return false
    } finally {
      setBusy(false)
    }
  }

  function ask(next: Confirm) {
    setError(null)
    setConfirm(next)
  }

  return (
    <div className="panel">
      {isAdmin ? (
        <div className="inset">
          <button className="go-btn" type="button" disabled={busy} onClick={() => setAddOpen(true)}>
            Add team
          </button>
        </div>
      ) : null}
      {busy && !confirm ? <Loader label="Saving" compact /> : null}
      {error && !confirm ? <p className="error inset">{error}</p> : null}
      {board.teams.length === 0 ? <p className="empty inset">No teams yet.</p> : null}
      {board.teams.map((team) => {
        const open = openId === team.id
        const players = orderSquad(team.players)
        return (
          <article key={team.id} className={open ? "team-card open" : "team-card"}>
            <header>
              <button
                type="button"
                className="team-toggle"
                aria-expanded={open}
                aria-controls={`team-players-${team.id}`}
                onClick={() => setOpenId(open ? null : team.id)}
              >
                <TeamBadge name={team.name} size={52} />
                <div className="team-id">
                  <strong>{team.name}</strong>
                  <p>
                    {team.players.length} Player{team.players.length === 1 ? "" : "s"}
                  </p>
                </div>
                <ChevronIcon />
              </button>
              {isAdmin ? (
                <div className="team-actions">
                  <button
                    type="button"
                    className="edit-btn"
                    aria-label={`Edit ${team.name}`}
                    disabled={busy}
                    onClick={() => setEdit({ kind: "team", teamId: team.id })}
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
                      ask({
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
            {open ? (
              <div id={`team-players-${team.id}`}>
                {players.length === 0 ? <p className="empty">No players yet.</p> : null}
                {players.length > 0 ? (
                  <ul className="roster">
                    {players.map((player) => (
                      <li key={player.id}>
                        <span className="who">
                          {player.shirt_number != null ? <em>#{player.shirt_number}</em> : null}
                          <span className="name">{player.name}</span>
                        </span>
                        {isAdmin ? (
                          <span className="roster-actions">
                            <button
                              type="button"
                              className="text"
                              disabled={busy}
                              onClick={() => setEdit({ kind: "player", player })}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="text"
                              disabled={busy}
                              onClick={() =>
                                ask({
                                  title: `Remove ${player.name}?`,
                                  body: `${player.name} will be taken off ${team.name}.`,
                                  confirmLabel: "Remove player",
                                  payload: { action: "deletePlayer", playerId: player.id },
                                })
                              }
                            >
                              Delete
                            </button>
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {isAdmin ? (
                  <PlayerForm
                    busy={busy}
                    onAdd={(name, shirtNumber) => run({ action: "createPlayer", teamId: team.id, name, shirtNumber })}
                  />
                ) : null}
              </div>
            ) : null}
          </article>
        )
      })}
      {isAdmin && board.teams.length >= 2 ? (
        <FixtureButton
          board={board}
          busy={busy}
          onAsk={(title, body, confirmLabel) =>
            ask({
              title,
              body,
              confirmLabel,
              danger: false,
              payload: { action: "generateFixtures", tournamentId: board.tournament.id },
            })
          }
        />
      ) : null}
      {edit?.kind === "team" ? (
        <TeamNamePrompt
          team={board.teams.find((team) => team.id === edit.teamId) ?? null}
          teams={board.teams}
          busy={busy}
          blocked={confirm != null}
          onCancel={() => setEdit(null)}
          onSave={(team, name) =>
            ask({
              title: `Save ${team.name}?`,
              body: `The team name becomes ${name}.`,
              confirmLabel: "Save",
              danger: false,
              payload: { action: "updateTeam", teamId: team.id, name },
            })
          }
        />
      ) : null}
      {edit?.kind === "player" ? (
        <PlayerEditPrompt
          player={edit.player}
          team={board.teams.find((team) => team.id === edit.player.team_id) ?? null}
          busy={busy}
          blocked={confirm != null}
          onCancel={() => setEdit(null)}
          onSave={(player, name, shirtNumber) =>
            ask({
              title: `Save ${player.name}?`,
              body: playerChange(player, name, shirtNumber),
              confirmLabel: "Save",
              danger: false,
              payload: { action: "updatePlayer", playerId: player.id, name, shirtNumber },
            })
          }
        />
      ) : null}
      {confirm ? (
        <ConfirmDialog
          title={confirm.title}
          body={confirm.body}
          confirmLabel={confirm.confirmLabel}
          busy={busy}
          danger={confirm.danger !== false}
          error={error}
          onCancel={() => {
            if (!busy) setConfirm(null)
          }}
          onConfirm={async () => {
            const saved = await run(confirm.payload)
            if (saved) setConfirm(null)
          }}
        />
      ) : null}
      {addOpen ? (
        <AddTeamDialog
          tournamentId={board.tournament.id}
          teams={board.teams}
          roster={(board.tournament.player_count ?? 11) + (board.tournament.sub_count ?? 7)}
          onClose={() => setAddOpen(false)}
          onSaved={onSaved}
        />
      ) : null}
    </div>
  )
}

type DraftPlayer = { key: number; name: string; shirt: string }

function checkedDraft(rows: DraftPlayer[], roster: number) {
  const filled = rows
    .map((row) => ({ name: row.name.trim().replace(/\s+/g, " "), shirt: row.shirt.trim() }))
    .filter((row) => row.name || row.shirt)
  if (filled.length > roster) return { error: `A team can list ${roster} players` }
  const names = new Set<string>()
  const shirts = new Set<number>()
  const players: Array<{ name: string; shirtNumber: number | null }> = []
  for (const row of filled) {
    if (!row.name) return { error: "Each player needs a name" }
    if (names.has(row.name.toLowerCase())) return { error: `${row.name} is listed twice` }
    names.add(row.name.toLowerCase())
    if (row.shirt === "") {
      players.push({ name: row.name, shirtNumber: null })
      continue
    }
    const shirt = Number(row.shirt)
    if (!Number.isInteger(shirt) || shirt < 1 || shirt > 99) return { error: "Shirt numbers are 1–99" }
    if (shirts.has(shirt)) return { error: `Shirt ${shirt} is used twice` }
    shirts.add(shirt)
    players.push({ name: row.name, shirtNumber: shirt })
  }
  return { players }
}

function AddTeamDialog({
  tournamentId,
  teams,
  roster,
  onClose,
  onSaved,
}: {
  tournamentId: number
  teams: Team[]
  roster: number
  onClose: () => void
  onSaved: () => Promise<unknown>
}) {
  const [mode, setMode] = useState<"one" | "file">("one")
  const [teamName, setTeamName] = useState("")
  const [rows, setRows] = useState<DraftPlayer[]>([{ key: 1, name: "", shirt: "" }])
  const [nextKey, setNextKey] = useState(2)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingCsv, setPendingCsv] = useState<string | null>(null)
  const [csvCounts, setCsvCounts] = useState({ teams: 0, players: 0 })
  const titleId = "add-team-title"

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy && !pendingCsv) onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose, pendingCsv])

  function updateRow(key: number, patch: Partial<DraftPlayer>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  }

  async function saveTeam(event: FormEvent) {
    event.preventDefault()
    const name = teamName.trim().replace(/\s+/g, " ")
    if (!name) {
      setError("Team name is required")
      return
    }
    if (teams.some((team) => team.name.toLowerCase() === name.toLowerCase())) {
      setError("That team name is already in this tournament")
      return
    }
    const draft = checkedDraft(rows, roster)
    if ("error" in draft) {
      setError(draft.error ?? "Check the players")
      return
    }
    setBusy(true)
    setError(null)
    let teamId: number | null = null
    try {
      const created = await adminCall({ action: "createTeam", tournamentId, name })
      teamId = Number(created?.team?.id)
      if (!Number.isInteger(teamId)) throw new Error("Could not save the team")
      for (const player of draft.players ?? []) {
        await adminCall({ action: "createPlayer", teamId, name: player.name, shirtNumber: player.shirtNumber })
      }
      await onSaved()
      onClose()
    } catch (reason) {
      await onSaved().catch(() => undefined)
      const message = reason instanceof Error ? reason.message : "Could not save"
      setError(teamId == null ? message : `${message} The team is saved. Close this and use Edit to finish the players.`)
    } finally {
      setBusy(false)
    }
  }

  async function onImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setError(null)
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
    const clash = teams.find((team) => named.names.some((item) => item.toLowerCase() === team.name.toLowerCase()))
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
    try {
      await adminCall({ action: "importTeams", tournamentId, csv: pendingCsv })
      setPendingCsv(null)
      await onSaved()
      onClose()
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
    <div
      className="dialog-back"
      role="presentation"
      onClick={() => {
        if (!busy && !pendingCsv) onClose()
      }}
    >
      <div
        className="dialog add-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId}>Add team</h2>
        <div className="segment squad-tabs" role="tablist" aria-label="How to add">
          <button type="button" aria-pressed={mode === "one"} onClick={() => setMode("one")}>
            Name and players
          </button>
          <button type="button" aria-pressed={mode === "file"} onClick={() => setMode("file")}>
            Import file
          </button>
        </div>
        {mode === "one" ? (
          <form className="form" onSubmit={saveTeam}>
            <label>
              Team name
              <input value={teamName} required maxLength={60} placeholder="Team name" onChange={(event) => setTeamName(event.target.value)} />
            </label>
            <div className="draft-players">
              {rows.map((row, index) => (
                <div className="draft-row" key={row.key}>
                  <input
                    placeholder={`Player ${index + 1}`}
                    aria-label={`Player ${index + 1}`}
                    maxLength={60}
                    value={row.name}
                    onChange={(event) => updateRow(row.key, { name: event.target.value })}
                  />
                  <input
                    className="shirt"
                    placeholder="#"
                    inputMode="numeric"
                    aria-label={`Shirt for player ${index + 1}`}
                    value={row.shirt}
                    onChange={(event) => updateRow(row.key, { shirt: event.target.value })}
                  />
                  <button
                    type="button"
                    className="chip-x"
                    aria-label={`Remove player ${index + 1}`}
                    disabled={busy}
                    onClick={() => setRows((current) => (current.length === 1 ? [{ ...current[0], name: "", shirt: "" }] : current.filter((item) => item.key !== row.key)))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="ghost wide"
              disabled={busy || rows.length >= roster}
              onClick={() => {
                setRows((current) => [...current, { key: nextKey, name: "", shirt: "" }])
                setNextKey((key) => key + 1)
              }}
            >
              Add another player
            </button>
            {error ? <p className="error" role="alert">{error}</p> : null}
            <div className="dialog-actions">
              <button type="button" className="secondary" disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="go-btn" disabled={busy}>
                {busy ? <Spinner /> : null}
                {busy ? "Saving" : "Add team"}
              </button>
            </div>
          </form>
        ) : (
          <div className="form">
            <p className="muted">One CSV can hold many teams. The header row is team, player, shirt. Shirt is optional, from 1 to 99.</p>
            <button type="button" className="secondary" onClick={downloadTemplate}>
              Download template
            </button>
            <label className="file">
              CSV file
              <input type="file" accept=".csv,text/csv" disabled={busy} onChange={onImport} />
            </label>
            {error ? <p className="error" role="alert">{error}</p> : null}
            <button type="button" className="secondary" disabled={busy} onClick={onClose}>
              Cancel
            </button>
          </div>
        )}
      </div>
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
            void loadCsv()
          }}
        />
      ) : null}
    </div>
  )
}

function FixtureButton({
  board,
  busy,
  onAsk,
}: {
  board: Board
  busy: boolean
  onAsk: (title: string, body: string, confirmLabel: string) => void
}) {
  const prompt = fixturePrompt(board.tournament.fixture_type, board.teams.length, board.matches)
  return (
    <div className="inset">
      <button
        className="go-btn"
        type="button"
        disabled={busy || !prompt.ready}
        onClick={() => onAsk(prompt.title, prompt.body, prompt.confirm)}
      >
        {prompt.confirm}
      </button>
      {!prompt.ready ? <p className="muted">{prompt.body}</p> : null}
    </div>
  )
}

function playerChange(player: Player, name: string, shirtNumber: number | null) {
  const shirt = shirtNumber == null ? "no shirt number" : `shirt ${shirtNumber}`
  return `${player.name} becomes ${name}, ${shirt}.`
}

function TeamNamePrompt({
  team,
  teams,
  busy,
  blocked,
  onCancel,
  onSave,
}: {
  team: Team | null
  teams: Team[]
  busy: boolean
  blocked: boolean
  onCancel: () => void
  onSave: (team: Team, name: string) => void
}) {
  const [name, setName] = useState(team?.name ?? "")
  const [error, setError] = useState<string | null>(null)
  const titleId = "team-name-title"
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy && !blocked) onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [blocked, busy, onCancel])
  if (!team) return null
  return (
    <div
      className="dialog-back"
      role="presentation"
      onClick={() => {
        if (!busy && !blocked) onCancel()
      }}
    >
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          const next = name.trim().replace(/\s+/g, " ")
          if (!next || next.length > 60) {
            setError("Team name is required")
            return
          }
          if (teams.some((item) => item.id !== team.id && item.name.toLowerCase() === next.toLowerCase())) {
            setError("That team name is already in this tournament")
            return
          }
          if (next === team.name) {
            onCancel()
            return
          }
          setError(null)
          onSave(team, next)
        }}
      >
        <h2 id={titleId}>Edit {team.name}</h2>
        <label className="stack-label">
          Team name
          <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
        </label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="go-btn" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </div>
  )
}

function PlayerEditPrompt({
  player,
  team,
  busy,
  blocked,
  onCancel,
  onSave,
}: {
  player: Player
  team: Team | null
  busy: boolean
  blocked: boolean
  onCancel: () => void
  onSave: (player: Player, name: string, shirtNumber: number | null) => void
}) {
  const [name, setName] = useState(player.name)
  const [shirt, setShirt] = useState(player.shirt_number == null ? "" : String(player.shirt_number))
  const [error, setError] = useState<string | null>(null)
  const titleId = "player-edit-title"
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy && !blocked) onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [blocked, busy, onCancel])
  return (
    <div
      className="dialog-back"
      role="presentation"
      onClick={() => {
        if (!busy && !blocked) onCancel()
      }}
    >
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          const next = name.trim().replace(/\s+/g, " ")
          if (!next || next.length > 60) {
            setError("Player name is required")
            return
          }
          const shirtNumber = shirt.trim() === "" ? null : Number(shirt)
          if (shirtNumber != null && (!Number.isInteger(shirtNumber) || shirtNumber < 1 || shirtNumber > 99)) {
            setError("Shirt numbers are 1–99")
            return
          }
          if (team?.players.some((item) => item.id !== player.id && item.shirt_number === shirtNumber && shirtNumber != null)) {
            setError(`Shirt ${shirtNumber} is already used on ${team.name}`)
            return
          }
          if (next === player.name && shirtNumber === player.shirt_number) {
            onCancel()
            return
          }
          setError(null)
          onSave(player, next, shirtNumber)
        }}
      >
        <h2 id={titleId}>Edit {player.name}</h2>
        <label className="stack-label">
          Player
          <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="stack-label">
          Shirt
          <input inputMode="numeric" value={shirt} placeholder="Optional" onChange={(event) => setShirt(event.target.value)} />
        </label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="go-btn" disabled={busy}>
            Save
          </button>
        </div>
      </form>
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
  const { isAdmin, email, isGuest } = useSession()
  const { theme, toggle } = useTheme()
  const nextTheme = theme === "light" ? "dark" : "light"
  const [halfMinutes, setHalfMinutes] = useState(board.tournament.half_minutes ?? 45)
  const [rounds, setRounds] = useState(board.tournament.rounds ?? 1)
  const [playerCount, setPlayerCount] = useState(board.tournament.player_count ?? 11)
  const [subCount, setSubCount] = useState(board.tournament.sub_count ?? 7)
  const [location, setLocation] = useState(board.tournament.location ?? "")
  const [startDate, setStartDate] = useState(board.tournament.start_date ?? "")
  const [fixtureType, setFixtureType] = useState(savedFixtureType(board.tournament.fixture_type))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const roster = playerCount + subCount

  useEffect(() => {
    setHalfMinutes(board.tournament.half_minutes ?? 45)
    setRounds(board.tournament.rounds ?? 1)
    setPlayerCount(board.tournament.player_count ?? 11)
    setSubCount(board.tournament.sub_count ?? 7)
    setLocation(board.tournament.location ?? "")
    setStartDate(board.tournament.start_date ?? "")
    setFixtureType(savedFixtureType(board.tournament.fixture_type))
  }, [
    board.tournament.half_minutes,
    board.tournament.rounds,
    board.tournament.player_count,
    board.tournament.sub_count,
    board.tournament.location,
    board.tournament.start_date,
    board.tournament.fixture_type,
  ])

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
        location,
        startDate,
        fixtureType,
      })
      await refresh(result.locked ? "A match has already started, so the rounds were left as they are." : "Saved.")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel settings">
      {isAdmin ? (
        <div className="inset">
          <Link className="go-btn" to="/">
            Switch tournament
          </Link>
        </div>
      ) : (
        <div className="inset">
          <Link className="go-btn" to="/">
            All tournaments
          </Link>
        </div>
      )}
      <section className="team-card">
        <h2>Appearance</h2>
        <button type="button" className="secondary" aria-pressed={theme === "light"} onClick={toggle}>
          Switch to {nextTheme}
        </button>
      </section>
      <section className="team-card">
        <h2>Account</h2>
        <p className="muted">{email ? email : isGuest ? "Guest · view only" : "Sign in, or continue as a guest."}</p>
        <Link className="sheet-btn" to="/account">
          {email ? "Account" : isGuest ? "Guest" : "Sign in"}
        </Link>
      </section>
      {isAdmin ? (
        <>
          <form className="team-card form" onSubmit={save}>
            <h2>Tournament</h2>
            <p className="muted">
              Each team can list {roster} players ({playerCount} starting and {subCount} subs). Extra time is set on the match sheet. Fixtures update when you generate them on Teams.
            </p>
            <label>
              Location
              <input value={location} required maxLength={80} onChange={(event) => setLocation(event.target.value)} />
            </label>
            <label>
              Start date
              <input type="date" required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
            </label>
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
            <button className="go-btn" type="submit" disabled={busy}>
              Save
            </button>
          </form>
        </>
      ) : (
        <p className="empty inset">Match controls, team edits, and the desk stay with an admin. Scores on this page are public.</p>
      )}
      {busy ? <Loader label="Saving" compact /> : null}
      {note ? <p className="ok inset">{note}</p> : null}
      {error ? <p className="error inset">{error}</p> : null}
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

function ChevronIcon() {
  return (
    <svg className="team-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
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
