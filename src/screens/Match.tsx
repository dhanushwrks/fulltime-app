import { memo, useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ConfirmDialog } from "../components/ConfirmDialog"
import { Console } from "../components/Console"
import { Loader, Spinner } from "../components/Loader"
import { TeamBadge } from "../components/TeamBadge"
import { VectorMark } from "../components/VectorMark"
import { adminCall, loadBoard } from "../lib/api"
import { useSession } from "../lib/session"
import { supabase } from "../lib/supabase"
import {
  clockSeconds,
  formatClock,
  isLive,
  matchMilestone,
  isOver,
  openPlay,
  orderSquad,
  phaseLabel,
  pitchState,
  squadSize,
  substitutionsOpen,
  whistleLabel,
} from "../../shared/match"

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
  second_started_at?: string | null
  first_added?: number | null
  second_added?: number | null
  first_added_at?: number | null
  second_added_at?: number | null
  phase_started_at?: string | null
  paused_at?: string | null
  home_xi?: number[] | null
  away_xi?: number[] | null
  abandon_reason?: string | null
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
  clock_seconds?: number | null
  created_at?: string | null
  replacement_player_id?: number | null
  assist_player_id?: number | null
}
type Detail = {
  tournament: {
    id: number
    name: string
    half_minutes?: number
    extra_minutes?: number
    player_count?: number | null
    sub_count?: number | null
  }
  teams: Team[]
  matches: MatchRow[]
  events: EventRow[]
}
type Pitch = ReturnType<typeof pitchState>
type Side = "start" | "bench"
type RecordSheet =
  | { teamId: number; step: "menu" }
  | { teamId: number; step: "kind"; kind: "goal" | "yellow" | "red"; playerId: number | null; assistId: number | null; minute: string; timeEdited?: boolean }
  | { teamId: number; step: "sub"; offId: number | null; onId: number | null; minute: string; timeEdited?: boolean }

export function MatchPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const matchId = Number(id)
  const { isAdmin } = useSession()
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [addedDraft, setAddedDraft] = useState("")
  const [hiddenMilestone, setHiddenMilestone] = useState<string | null>(null)
  const [abandonReason, setAbandonReason] = useState("")
  const [abandonOpen, setAbandonOpen] = useState(false)
  const [whistleOpen, setWhistleOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [sheet, setSheet] = useState<RecordSheet | null>(null)
  const holdError = useRef(false)
  const loadGen = useRef(0)
  const saving = useRef(false)
  const match = detail?.matches.find((row) => row.id === matchId)
  const half = detail?.tournament.half_minutes ?? 45
  const extra = match?.extra_minutes ?? detail?.tournament.extra_minutes ?? 0
  const played = match && "played_seconds" in match ? (match.played_seconds ?? 0) : null

  useEffect(() => {
    let stop = false
    let pending = false
    const refresh = () => {
      if (pending) return
      pending = true
      const ticket = ++loadGen.current
      fetchMatch(matchId)
        .then((next) => {
          if (stop || ticket !== loadGen.current) return
          setDetail(next)
          if (!holdError.current) setError(null)
        })
        .catch((reason: Error) => {
          if (stop || ticket !== loadGen.current) return
          setError(reason.message)
        })
        .finally(() => {
          pending = false
        })
    }
    refresh()
    const timer = window.setInterval(refresh, 15000)
    const channel = supabase
      .channel(`match-${matchId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `id=eq.${matchId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "match_events", filter: `match_id=eq.${matchId}` }, refresh)
      .subscribe()
    return () => {
      stop = true
      window.clearInterval(timer)
      supabase.removeChannel(channel)
    }
  }, [matchId])

  useEffect(() => {
    setAddedDraft("")
    setHiddenMilestone(null)
  }, [match?.id, match?.status, match?.first_added, match?.second_added])

  useEffect(() => {
    setSheet(null)
    setWhistleOpen(false)
    setAbandonOpen(false)
  }, [match?.id, match?.status, match?.paused_at])

  function note(message: string) {
    holdError.current = true
    setError(message)
  }

  async function run(payload: Record<string, unknown>, onSaved?: () => void) {
    if (saving.current) return false
    saving.current = true
    setBusy(true)
    setError(null)
    holdError.current = false
    try {
      await adminCall(payload)
      onSaved?.()
      const ticket = ++loadGen.current
      try {
        const next = await fetchMatch(matchId)
        if (ticket === loadGen.current) setDetail(next)
      } catch (reason) {
        if (ticket === loadGen.current) {
          setError(reason instanceof Error ? reason.message : "Saved, but the sheet did not refresh")
        }
      }
      return true
    } catch (reason) {
      holdError.current = true
      setError(reason instanceof Error ? reason.message : "Could not save")
      return false
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  function saveAdded(event: FormEvent) {
    event.preventDefault()
    const minutes = Number(addedDraft)
    if (addedDraft.trim() === "" || !Number.isInteger(minutes) || minutes < 0 || minutes > 30) {
      note("Added time must be 0–30 minutes")
      return
    }
    void run({ action: "addTime", matchId, minutes })
  }

  if (error && !detail) return <p className="error">{error}</p>
  if (!detail || !match) {
    if (detail && !match) return <p className="error">That fixture is not on the sheet.</p>
    return (
      <Console title="Fulltime">
        <Loader label="Loading match" />
      </Console>
    )
  }

  const events = detail.events.filter((event) => event.match_id === match.id)
  const notes = [...events].sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0) || a.id - b.id)
  const home = detail.teams.find((team) => team.id === match.home_team_id)
  const away = detail.teams.find((team) => team.id === match.away_team_id)
  const names = new Map(detail.teams.flatMap((team) => team.players.map((player) => [player.id, player.name])))
  const limits = squadSize(detail.tournament.player_count, detail.tournament.sub_count)
  const homePitch = pitchState(home?.players ?? [], match.home_team_id, events, limits.starters, namedIds(match.home_xi))
  const awayPitch = pitchState(away?.players ?? [], match.away_team_id, events, limits.starters, namedIds(match.away_xi))
  const over = isOver(match.status)
  const paused = Boolean(match.paused_at)
  const scoring = openPlay(match.status, match.paused_at)
  const stopping = substitutionsOpen(match.status, match.paused_at)
  const recording = isAdmin && !over && match.status !== "scheduled"
  const linedUp = match.status === "scheduled"
  const stoppage =
    match.status === "first_half" || match.status === "halftime"
      ? (match.first_added ?? 0)
      : match.status === "second_half" || match.status === "finished"
        ? (match.second_added ?? 0)
        : 0
  const frozenSeconds = clockSeconds(match.status, match.phase_started_at, half, extra, match.paused_at ?? null, Date.now(), played)
  const halfStamp = typeof match.half_seconds === "number" ? match.half_seconds : match.status === "halftime" ? (match.played_seconds ?? null) : null
  const fullStamp = typeof match.full_seconds === "number" ? match.full_seconds : match.status === "finished" && (match.played_seconds ?? 0) > 0 ? (match.played_seconds ?? null) : null
  const timeline = match.status === "scheduled" ? [] : matchTimeline(match, notes, half)

  return (
    <Console title={detail.tournament.name} tournamentId={detail.tournament.id} section="matches">
    <section className="sheet-page">
      <p className="kicker">
        <Link to={`/t/${detail.tournament.id}`}>Matches</Link>
        <span>Round {match.round}</span>
      </p>
      <p className={isLive(match.status) ? "phase live" : "phase"}>
        {paused ? `${phaseLabel(match.status)} · paused` : phaseLabel(match.status)}
      </p>
      {isLive(match.status) ? (
        <TickingClock
          status={match.status}
          phaseStartedAt={match.phase_started_at ?? null}
          half={half}
          extra={extra}
          pausedAt={match.paused_at ?? null}
          played={played}
          stoppage={stoppage}
        />
      ) : match.status === "finished" && frozenSeconds > 0 ? (
        <p className="clock">{formatClock(frozenSeconds)}</p>
      ) : null}
      {halfStamp != null || fullStamp != null ? (
        <p className="stamps">
          {halfStamp != null ? `Half time ${formatClock(halfStamp)}` : ""}
          {halfStamp != null && fullStamp != null ? " · " : ""}
          {fullStamp != null ? `Full time ${formatClock(fullStamp)}` : ""}
        </p>
      ) : null}
      <div className="scoreboard">
        <ScoreFace
          interactive={recording && !busy}
          score={match.score.home}
          name={match.home?.name ?? "Home"}
          onPress={() => setSheet({ teamId: match.home_team_id, step: "menu" })}
        />
        <ScoreFace
          interactive={recording && !busy}
          score={match.score.away}
          name={match.away?.name ?? "Away"}
          crestAfter
          onPress={() => setSheet({ teamId: match.away_team_id, step: "menu" })}
        />
      </div>
      {recording ? <p className="tap-hint">Tap a score to record a goal, card, or substitution.</p> : null}
      {homePitch.playingShort || awayPitch.playingShort ? (
        <p className="short">
          {[homePitch.playingShort ? `${match.home?.name ?? "Home"} can bring a substitute on` : "", awayPitch.playingShort ? `${match.away?.name ?? "Away"} can bring a substitute on` : ""]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {busy ? <Loader label="Saving" compact /> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}

      {linedUp ? (
        <LineupBoard
          homeName={home?.name ?? match.home?.name ?? "Home"}
          awayName={away?.name ?? match.away?.name ?? "Away"}
          home={home}
          away={away}
          homePitch={homePitch}
          awayPitch={awayPitch}
          isAdmin={isAdmin}
          busy={busy}
          scheduled
          starterLimit={limits.starters}
          onHome={(ids) => run({ action: "setLineup", matchId: match.id, teamId: match.home_team_id, playerIds: ids })}
          onAway={(ids) => run({ action: "setLineup", matchId: match.id, teamId: match.away_team_id, playerIds: ids })}
          onReject={note}
        />
      ) : null}

      {isAdmin && !over ? (
        <div className="whistle-block">
          <p className="kicker">Referee's whistle</p>
          <button className="whistle" type="button" disabled={busy} onClick={() => setWhistleOpen(true)}>
            {whistleLabel(match.status)}
          </button>
          {openPlay(match.status, null) ? (
            <button
              className="secondary"
              type="button"
              disabled={busy}
              onClick={() => run({ action: paused ? "resume" : "pause", matchId: match.id })}
            >
              {paused ? "Resume clock" : "Pause clock"}
            </button>
          ) : null}
          {match.status === "scheduled" ? (
            <button className="ghost wide" type="button" disabled={busy} onClick={() => setCancelOpen(true)}>
              Cancel match
            </button>
          ) : (
            <button
              className="abandon-btn"
              type="button"
              disabled={busy}
              onClick={() => {
                setAbandonReason("")
                setAbandonOpen(true)
              }}
            >
              Abandon match
            </button>
          )}
        </div>
      ) : null}

      {isAdmin && events.length > 0 ? (
        <button className="ghost wide" type="button" disabled={busy} onClick={() => run({ action: "undoEvent", matchId: match.id })}>
          Undo last note
        </button>
      ) : null}

      {match.status !== "scheduled" ? (
        <MatchTimeline
          rows={timeline}
          homeTeamId={match.home_team_id}
          names={names}
          abandoned={match.status === "abandoned"}
          reason={match.abandon_reason ?? null}
        />
      ) : null}

      {!linedUp ? (
        <LineupBoard
          homeName={home?.name ?? match.home?.name ?? "Home"}
          awayName={away?.name ?? match.away?.name ?? "Away"}
          home={home}
          away={away}
          homePitch={homePitch}
          awayPitch={awayPitch}
          isAdmin={isAdmin}
          busy={busy}
          scheduled={false}
          starterLimit={limits.starters}
          onHome={(ids) => run({ action: "setLineup", matchId: match.id, teamId: match.home_team_id, playerIds: ids })}
          onAway={(ids) => run({ action: "setLineup", matchId: match.id, teamId: match.away_team_id, playerIds: ids })}
          onReject={note}
        />
      ) : null}

      {cancelOpen ? (
        <ConfirmDialog
          title="Cancel this match?"
          body="It leaves the fixture list. This is only for a match that has not started."
          confirmLabel="Cancel match"
          busy={busy}
          onCancel={() => {
            if (!busy) setCancelOpen(false)
          }}
          onConfirm={() => {
            void run({ action: "cancelMatch", matchId: match.id }).then((saved) => {
              if (saved) navigate(`/t/${detail.tournament.id}`)
              else setCancelOpen(false)
            })
          }}
        />
      ) : null}
      {isAdmin && !over ? (
        <LiveMilestone
          status={match.status}
          phaseStartedAt={match.phase_started_at ?? null}
          half={half}
          extra={extra}
          pausedAt={match.paused_at ?? null}
          played={played}
          firstAdded={match.first_added}
          secondAdded={match.second_added}
          halfColumn={"first_added" in match}
          fullColumn={"second_added" in match}
          hidden={hiddenMilestone}
          busy={busy}
          draft={addedDraft}
          onDraft={setAddedDraft}
          onHide={(kind) => {
            if (!busy) setHiddenMilestone(kind)
          }}
          onCall={() => {
            void run({ action: "whistle", matchId: match.id })
          }}
          onAdd={saveAdded}
        />
      ) : null}
      {whistleOpen ? (
        <WhistleConfirm
          status={match.status}
          phaseStartedAt={match.phase_started_at ?? null}
          half={half}
          extra={extra}
          pausedAt={match.paused_at ?? null}
          played={played}
          busy={busy}
          onCancel={() => {
            if (!busy) setWhistleOpen(false)
          }}
          onConfirm={() => {
            void run({ action: "whistle", matchId: match.id }).then((saved) => {
              if (saved) setWhistleOpen(false)
            })
          }}
        />
      ) : null}
      {abandonOpen ? (
        <AbandonDialog
          reason={abandonReason}
          busy={busy}
          error={error}
          onReason={setAbandonReason}
          onCancel={() => {
            if (!busy) setAbandonOpen(false)
          }}
          onConfirm={() => {
            const reason = abandonReason.trim().replace(/\s+/g, " ")
            if (reason.length < 1 || reason.length > 200) {
              note("Say why this match is being closed (up to 200 characters)")
              return
            }
            void run({ action: "abandon", matchId: match.id, reason }).then((saved) => {
              if (saved) setAbandonOpen(false)
            })
          }}
        />
      ) : null}
      {sheet ? (
        <TeamSheet
          sheet={sheet}
          clockStatus={match.status}
          phaseStartedAt={match.phase_started_at ?? null}
          half={half}
          extra={extra}
          pausedAt={match.paused_at ?? null}
          played={played}
          busy={busy}
          error={error}
          teamName={sheet.teamId === match.home_team_id ? (match.home?.name ?? "Home") : (match.away?.name ?? "Away")}
          team={sheet.teamId === match.home_team_id ? home : away}
          pitch={sheet.teamId === match.home_team_id ? homePitch : awayPitch}
          events={events.filter((event) => event.team_id === sheet.teamId)}
          canScore={scoring}
          canSub={stopping}
          onChange={setSheet}
          onClose={() => setSheet(null)}
          onError={note}
          onEvent={(player, kind, at, assistId, seconds) =>
            run(
              {
                action: "recordEvent",
                matchId: match.id,
                playerId: player.id,
                teamId: player.team_id,
                kind,
                minute: at,
                seconds,
                ...(kind === "goal" && assistId != null ? { assistId } : {}),
              },
              () => setSheet(null),
            )
          }
          onSub={(offId, onId, at, seconds) =>
            run(
              {
                action: "substitute",
                matchId: match.id,
                playerId: offId,
                replacementId: onId,
                teamId: sheet.teamId,
                minute: at,
                seconds,
              },
              () => setSheet(null),
            )
          }
        />
      ) : null}
    </section>
    </Console>
  )
}

const LineupBoard = memo(function LineupBoard({
  homeName,
  awayName,
  home,
  away,
  homePitch,
  awayPitch,
  isAdmin,
  busy,
  scheduled,
  starterLimit,
  onHome,
  onAway,
  onReject,
}: {
  homeName: string
  awayName: string
  home: Team | undefined
  away: Team | undefined
  homePitch: Pitch
  awayPitch: Pitch
  isAdmin: boolean
  busy: boolean
  scheduled: boolean
  starterLimit: number
  onHome: (ids: number[]) => Promise<boolean>
  onAway: (ids: number[]) => Promise<boolean>
  onReject: (message: string) => void
}) {
  const [side, setSide] = useState<"home" | "away">("home")
  return (
    <div className="lineup-board">
      <div className="segment squad-tabs" role="tablist" aria-label="Team">
        <button type="button" role="tab" aria-selected={side === "home"} aria-pressed={side === "home"} onClick={() => setSide("home")}>
          <span className="tab-name">{homeName}</span>
          <span className="tab-count">{scheduled ? homePitch.starters.length : homePitch.on.size}</span>
        </button>
        <button type="button" role="tab" aria-selected={side === "away"} aria-pressed={side === "away"} onClick={() => setSide("away")}>
          <span className="tab-name">{awayName}</span>
          <span className="tab-count">{scheduled ? awayPitch.starters.length : awayPitch.on.size}</span>
        </button>
      </div>
      <div hidden={side !== "home"}>
        <TeamBlock
          team={home}
          pitch={homePitch}
          isAdmin={isAdmin}
          busy={busy}
          scheduled={scheduled}
          starterLimit={starterLimit}
          onLineup={onHome}
          onReject={onReject}
        />
      </div>
      <div hidden={side !== "away"}>
        <TeamBlock
          team={away}
          pitch={awayPitch}
          isAdmin={isAdmin}
          busy={busy}
          scheduled={scheduled}
          starterLimit={starterLimit}
          onLineup={onAway}
          onReject={onReject}
        />
      </div>
    </div>
  )
})

function TeamBlock({
  team,
  pitch,
  isAdmin,
  busy,
  scheduled,
  starterLimit,
  onLineup,
  onReject,
}: {
  team: Team | undefined
  pitch: Pitch
  isAdmin: boolean
  busy: boolean
  scheduled: boolean
  starterLimit: number
  onLineup: (ids: number[]) => Promise<boolean>
  onReject: (message: string) => void
}) {
  const players = team?.players ?? []
  const byId = new Map(players.map((player) => [player.id, player]))
  if (players.length === 0) return <p className="empty">No players on this side yet.</p>
  if (isAdmin && scheduled) {
    return (
      <LineupDrag
        players={players}
        starters={pitch.starters}
        limit={starterLimit}
        busy={busy}
        onSave={onLineup}
        onReject={onReject}
      />
    )
  }
  return <PitchLists players={players} byId={byId} pitch={pitch} />
}

function PitchLists({
  players,
  byId,
  pitch,
}: {
  players: Player[]
  byId: Map<number, Player>
  pitch: Pitch
}) {
  const on = orderSquad(players).filter((player) => pitch.on.has(player.id))
  const bench = pitch.bench.map((id) => byId.get(id)).filter((player): player is Player => Boolean(player))
  const sent = orderSquad(players).filter((player) => pitch.sentOff.has(player.id))
  const panes = [
    { id: "on" as const, label: `On pitch · ${on.length}` },
    { id: "bench" as const, label: `Bench · ${bench.length}` },
    ...(sent.length > 0 ? [{ id: "sent" as const, label: `Sent off · ${sent.length}` }] : []),
  ]
  const [pane, setPane] = useState(panes[0].id)
  const active = panes.some((item) => item.id === pane) ? pane : "on"
  return (
    <>
      <div className="segment squad-tabs" role="tablist" aria-label="Squad">
        {panes.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active === item.id}
            aria-pressed={active === item.id}
            onClick={() => setPane(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {active === "on" ? <PlayerList players={on} empty="Nobody is on the pitch." /> : null}
      {active === "sent" ? <PlayerList players={sent} tag="Off" /> : null}
      {active === "bench" ? <PlayerList players={bench} empty="The bench is empty." /> : null}
    </>
  )
}

function PlayerList({ players, empty, tag }: { players: Player[]; empty?: string; tag?: string }) {
  if (players.length === 0) return empty ? <p className="empty">{empty}</p> : null
  return (
    <ul className="players">
      {players.map((player) => (
        <li key={player.id}>
          <span className="who">
            <VectorMark kind="player" id={player.id} name={player.name} size={28} />
            {player.shirt_number ? <em>{player.shirt_number}</em> : null}
            <span className="name">{player.name}</span>
          </span>
          {tag ? <em>{tag}</em> : null}
        </li>
      ))}
    </ul>
  )
}

type Drag = { id: number; origin: Side; x: number; y: number; ox: number; oy: number; zone: Side | null }

function targetAt(x: number, y: number): { zone: Side | null; playerId: number | null } {
  for (const node of document.elementsFromPoint(x, y)) {
    if (!(node instanceof Element) || node.closest(".drag-ghost")) continue
    const zoneAttr = node.closest("[data-zone]")?.getAttribute("data-zone")
    const zone: Side | null = zoneAttr === "start" || zoneAttr === "bench" ? zoneAttr : null
    if (!zone) continue
    const raw = node.closest("[data-player-id]")?.getAttribute("data-player-id")
    const playerId = raw == null ? null : Number(raw)
    return { zone, playerId: playerId != null && Number.isInteger(playerId) ? playerId : null }
  }
  return { zone: null, playerId: null }
}

function LineupDrag({
  players,
  starters,
  limit,
  busy,
  onSave,
  onReject,
}: {
  players: Player[]
  starters: number[]
  limit: number
  busy: boolean
  onSave: (ids: number[]) => Promise<boolean>
  onReject: (message: string) => void
}) {
  const signature = starters.join(",")
  const [ids, setIds] = useState(starters)
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const saving = useRef(false)
  useEffect(() => {
    if (saving.current || dragRef.current) return
    setIds(signature === "" ? [] : signature.split(",").map(Number))
  }, [signature])
  const cap = Math.min(11, Math.max(1, limit))
  const chosen = new Set(ids)
  const byId = new Map(players.map((player) => [player.id, player]))
  const starting = ids.flatMap((id) => {
    const player = byId.get(id)
    return player ? [player] : []
  })
  const bench = orderSquad(players).filter((player) => !chosen.has(player.id))

  async function commit(next: number[]) {
    const previous = ids
    saving.current = true
    setIds(next)
    const saved = await onSave(next)
    saving.current = false
    if (!saved) setIds(previous)
  }

  async function move(id: number, to: Side, ontoId: number | null) {
    if (busy || saving.current) return
    const fromStart = ids.includes(id)
    if (to === "start" && fromStart) {
      if (ontoId == null || ontoId === id || !ids.includes(ontoId)) return
      const next = ids.filter((item) => item !== id)
      const index = next.indexOf(ontoId)
      next.splice(index < 0 ? next.length : index, 0, id)
      await commit(next)
      return
    }
    if (to === "bench" && !fromStart) return
    if (to === "start") {
      if (ids.length >= cap) {
        if (ontoId == null || !ids.includes(ontoId)) {
          onReject(`This side already has ${cap} starters. Send one to the bench, or drag this player onto a starter to swap.`)
          return
        }
        await commit(ids.map((item) => (item === ontoId ? id : item)))
        return
      }
      const next = [...ids]
      const index = ontoId == null ? -1 : next.indexOf(ontoId)
      next.splice(index < 0 ? next.length : index, 0, id)
      await commit(next)
      return
    }
    if (ids.length <= 1) {
      onReject("Keep at least one starter")
      return
    }
    await commit(ids.filter((item) => item !== id))
  }

  function pointerDown(event: PointerEvent<HTMLDivElement>, id: number, origin: Side) {
    if (busy || event.button !== 0) return
    event.preventDefault()
    const start: Drag = { id, origin, x: event.clientX, y: event.clientY, ox: event.clientX, oy: event.clientY, zone: origin }
    dragRef.current = start
    setDrag(start)
    const follow = (point: { clientX: number; clientY: number }) => {
      const current = dragRef.current
      if (!current) return
      const hit = targetAt(point.clientX, point.clientY)
      const next = { ...current, x: point.clientX, y: point.clientY, zone: hit.zone }
      dragRef.current = next
      setDrag(next)
    }
    const finish = (point: { clientX: number; clientY: number }) => {
      window.removeEventListener("pointermove", follow)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", finish)
      const current = dragRef.current
      dragRef.current = null
      setDrag(null)
      if (!current) return
      const moved = Math.hypot(point.clientX - current.ox, point.clientY - current.oy) > 8
      if (!moved) {
        void move(current.id, current.origin === "start" ? "bench" : "start", null)
        return
      }
      const hit = targetAt(point.clientX, point.clientY)
      if (hit.zone) void move(current.id, hit.zone, hit.playerId)
    }
    window.addEventListener("pointermove", follow)
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", finish)
  }

  const ghost = drag ? players.find((player) => player.id === drag.id) : undefined
  return (
    <div className="lineup">
      <p className="muted">Use Bench or Play to move a player. Drag onto the other group, or onto a starter to swap.</p>
      <div className="lineup-zones">
        <LineupZone
          zone="start"
          title={`Starting · ${starting.length}/${cap}`}
          players={starting}
          hot={drag?.zone === "start"}
          empty="Tap Play on a substitute to add them."
          busy={busy}
          draggingId={drag?.id ?? null}
          onPointerDown={pointerDown}
          onMove={move}
        />
        <LineupZone
          zone="bench"
          title={`Substitutes · ${bench.length}`}
          players={bench}
          hot={drag?.zone === "bench"}
          empty="No substitutes."
          busy={busy}
          draggingId={drag?.id ?? null}
          onPointerDown={pointerDown}
          onMove={move}
        />
      </div>
      {ghost && drag ? (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }}>
          {ghost.shirt_number ? `${ghost.shirt_number} ` : ""}
          {ghost.name}
        </div>
      ) : null}
    </div>
  )
}

function LineupZone({
  zone,
  title,
  players,
  hot,
  empty,
  busy,
  draggingId,
  onPointerDown,
  onMove,
}: {
  zone: Side
  title: string
  players: Player[]
  hot: boolean
  empty: string
  busy: boolean
  draggingId: number | null
  onPointerDown: (event: PointerEvent<HTMLDivElement>, id: number, origin: Side) => void
  onMove: (id: number, to: Side, ontoId: number | null) => void
}) {
  return (
    <div className={hot ? "lineup-zone hot" : "lineup-zone"} data-zone={zone} aria-label={title}>
      <h3>{title}</h3>
      {players.length === 0 ? <p className="muted">{empty}</p> : null}
      {players.map((player) => (
        <div
          key={player.id}
          className={draggingId === player.id ? "drag-row lifting" : "drag-row"}
          data-player-id={player.id}
          onPointerDown={(event) => {
            if (event.target instanceof Element && event.target.closest("button")) return
            onPointerDown(event, player.id, zone)
          }}
        >
          <span className="grip" aria-hidden="true">
            ⋮⋮
          </span>
          <VectorMark kind="player" id={player.id} name={player.name} size={28} />
          {player.shirt_number ? <em>{player.shirt_number}</em> : null}
          <span className="name">{player.name}</span>
          <button
            type="button"
            className="move-btn"
            disabled={busy}
            onClick={() => onMove(player.id, zone === "start" ? "bench" : "start", null)}
          >
            {zone === "start" ? "Bench" : "Play"}
          </button>
        </div>
      ))}
    </div>
  )
}

function ScoreFace({
  interactive,
  score,
  name,
  crestAfter = false,
  onPress,
}: {
  interactive: boolean
  score: number
  name: string
  crestAfter?: boolean
  onPress: () => void
}) {
  const crest = <TeamBadge name={name} size={36} />
  const label = <span className="name">{name}</span>
  const body = (
    <>
      <strong>{score}</strong>
      <span className={crestAfter ? "who end" : "who"}>
        {crestAfter ? label : crest}
        {crestAfter ? crest : label}
      </span>
    </>
  )
  if (!interactive) return <div className={crestAfter ? "away" : undefined}>{body}</div>
  return (
    <button
      type="button"
      className={crestAfter ? "score-hit away" : "score-hit"}
      onClick={onPress}
      aria-label={`Record an event for ${name}`}
    >
      {body}
    </button>
  )
}

function AbandonDialog({
  reason,
  busy,
  error,
  onReason,
  onCancel,
  onConfirm,
}: {
  reason: string
  busy: boolean
  error: string | null
  onReason: (value: string) => void
  onCancel: () => void
  onConfirm: () => void
}) {
  const titleId = "abandon-title"
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onCancel])
  return (
    <div className="dialog-back" role="presentation" onClick={() => { if (!busy) onCancel() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>Abandon this match?</h2>
        <p>The score stays. An abandoned match does not take points on the table.</p>
        <label className="stack-label">
          Reason
          <textarea value={reason} maxLength={200} rows={3} onChange={(event) => onReason(event.target.value)} />
        </label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="abandon-btn" disabled={busy || reason.trim().length < 1} onClick={onConfirm}>
            {busy ? <Spinner /> : null}
            {busy ? "Closing" : "Close match"}
          </button>
        </div>
      </div>
    </div>
  )
}

function checkedMinute(value: string) {
  const at = Number(value)
  if (!Number.isInteger(at) || at < 0 || at > 150) return null
  return at
}

function TeamSheet({
  sheet,
  clockStatus,
  phaseStartedAt,
  half,
  extra,
  pausedAt,
  played,
  busy,
  error,
  teamName,
  team,
  pitch,
  events,
  canScore,
  canSub,
  onChange,
  onClose,
  onError,
  onEvent,
  onSub,
}: {
  sheet: RecordSheet
  clockStatus: string
  phaseStartedAt: string | null
  half: number
  extra: number
  pausedAt: string | null
  played: number | null
  busy: boolean
  error: string | null
  teamName: string
  team: Team | undefined
  pitch: Pitch
  events: EventRow[]
  canScore: boolean
  canSub: boolean
  onChange: (sheet: RecordSheet) => void
  onClose: () => void
  onError: (message: string) => void
  onEvent: (player: Player, kind: "goal" | "yellow" | "red", minute: number, assistId: number | null, seconds: number) => Promise<boolean>
  onSub: (offId: number, onId: number, minute: number, seconds: number) => Promise<boolean>
}) {
  const clock = useClock(clockStatus, phaseStartedAt, half, extra, pausedAt, played)
  const minuteNow = clock.minute
  const secondsNow = clock.seconds
  const players = team?.players ?? []
  const byId = new Map(players.map((player) => [player.id, player]))
  const onPitch = orderSquad(players.filter((player) => pitch.on.has(player.id)))
  const replacing = orderSquad(
    pitch.toReplace.map((id) => byId.get(id)).filter((player): player is Player => Boolean(player)),
  )
  const bench = orderSquad(pitch.bench.map((id) => byId.get(id)).filter((player): player is Player => Boolean(player)))
  const canChange = onPitch.length + replacing.length > 0 && bench.length > 0
  const titleId = "team-sheet-title"
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose])

  function openKind(kind: "goal" | "yellow" | "red") {
    onChange({ teamId: sheet.teamId, step: "kind", kind, playerId: null, assistId: null, minute: String(minuteNow) })
  }

  const selected =
    sheet.step === "kind" && sheet.playerId != null ? byId.get(sheet.playerId) : undefined
  const secondYellow =
    sheet.step === "kind" &&
    sheet.kind === "yellow" &&
    selected != null &&
    events.some((event) => event.player_id === selected.id && event.kind === "yellow")

  return (
    <div className="dialog-back" role="presentation" onClick={() => { if (!busy) onClose() }}>
      <div className="dialog action-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{teamName}</h2>
        {error ? <p className="error" role="alert">{error}</p> : null}
        {sheet.step === "menu" ? (
          <div className="choice-list">
            <button type="button" className="choice goal" disabled={busy || !canScore} onClick={() => openKind("goal")}>
              Goal
            </button>
            <button type="button" className="choice yellow" disabled={busy || !canScore} onClick={() => openKind("yellow")}>
              Yellow
            </button>
            <button type="button" className="choice red" disabled={busy || !canScore} onClick={() => openKind("red")}>
              Red
            </button>
            {!canScore ? <p className="muted">Goals and cards are only in open play.</p> : null}
            <button
              type="button"
              className="choice sub"
              disabled={busy || !canSub || !canChange}
              onClick={() => onChange({ teamId: sheet.teamId, step: "sub", offId: null, onId: null, minute: String(minuteNow) })}
            >
              Substitute
            </button>
            {!canSub ? <p className="muted">Substitutions are only during the match.</p> : null}
            {canSub && bench.length < 1 ? <p className="muted">Nobody is on the bench.</p> : null}
            <button type="button" className="ghost wide" onClick={onClose}>
              Cancel
            </button>
          </div>
        ) : null}
        {sheet.step === "kind" ? (
          <form
            className="form"
            onSubmit={async (event) => {
              event.preventDefault()
              if (busy) return
              const at = sheet.timeEdited ? checkedMinute(sheet.minute) : minuteNow
              const seconds = sheet.timeEdited ? (at ?? 0) * 60 : secondsNow
              const player = sheet.playerId == null ? undefined : byId.get(sheet.playerId)
              if (!player) {
                onError("Pick a player")
                return
              }
              if (at == null) {
                onError("The minute must be from 0 to 150")
                return
              }
              const saved = await onEvent(player, sheet.kind, at, sheet.kind === "goal" ? sheet.assistId : null, seconds)
              if (saved) onClose()
            }}
          >
            <p className="muted">
              {sheet.kind === "goal" ? "Goal" : secondYellow ? "Second yellow" : sheet.kind === "yellow" ? "Yellow" : "Red"}
            </p>
            {secondYellow ? <p className="short">A second yellow sends this player off. Bring a substitute on in their place.</p> : null}
            {sheet.kind === "red" && selected ? <p className="short">This player is sent off. Bring a substitute on in their place.</p> : null}
            <div className="pick-list">
              {onPitch.length === 0 ? <p className="empty">Nobody is on the pitch.</p> : null}
              {onPitch.map((player) => {
                const booked = events.some((item) => item.player_id === player.id && item.kind === "yellow")
                return (
                  <button
                    key={player.id}
                    type="button"
                    className="player-pick"
                    aria-pressed={sheet.playerId === player.id}
                    onClick={() => onChange({ ...sheet, playerId: player.id, assistId: sheet.assistId === player.id ? null : sheet.assistId })}
                  >
                    <VectorMark kind="player" id={player.id} name={player.name} size={28} />
                    {player.shirt_number ? <em>{player.shirt_number}</em> : null}
                    <span className="name">{player.name}</span>
                    {booked ? <em className="mark-y">Y</em> : null}
                  </button>
                )
              })}
            </div>
            {sheet.kind === "goal" ? (
              <label>
                Assist
                <select
                  value={sheet.assistId ?? ""}
                  onChange={(event) => {
                    const value = event.target.value
                    onChange({ ...sheet, assistId: value === "" ? null : Number(value) })
                  }}
                >
                  <option value="">No assist</option>
                  {onPitch
                    .filter((player) => player.id !== sheet.playerId)
                    .map((player) => (
                      <option key={player.id} value={player.id}>
                        {player.shirt_number ? `${player.shirt_number} ${player.name}` : player.name}
                      </option>
                    ))}
                </select>
              </label>
            ) : null}
            <label>
              Time
              <input
                inputMode="numeric"
                value={sheet.timeEdited ? sheet.minute : formatClock(secondsNow)}
                onChange={(event) => onChange({ ...sheet, minute: event.target.value, timeEdited: true })}
              />
            </label>
            <button className="whistle" type="submit" disabled={busy}>
              {busy ? <Spinner /> : null}
              {busy ? "Saving" : `Save ${sheet.kind === "goal" ? "goal" : secondYellow ? "second yellow" : sheet.kind === "yellow" ? "yellow" : "red"}`}
            </button>
            <button type="button" className="ghost wide" onClick={() => onChange({ teamId: sheet.teamId, step: "menu" })}>
              Back
            </button>
          </form>
        ) : null}
        {sheet.step === "sub" ? (
          <form
            className="form"
            onSubmit={async (event) => {
              event.preventDefault()
              if (busy) return
              const at = sheet.timeEdited ? checkedMinute(sheet.minute) : minuteNow
              const seconds = sheet.timeEdited ? (at ?? 0) * 60 : secondsNow
              if (sheet.offId == null || sheet.onId == null) {
                onError("Pick who is coming off and who is coming on")
                return
              }
              if (at == null) {
                onError("The minute must be from 0 to 150")
                return
              }
              const saved = await onSub(sheet.offId, sheet.onId, at, seconds)
              if (saved) onClose()
            }}
          >
            <p className="side-label">Coming off</p>
            <div className="pick-list">
              {onPitch.length + replacing.length === 0 ? <p className="empty">Nobody can come off.</p> : null}
              {onPitch.map((player) => (
                <button
                  key={player.id}
                  type="button"
                  className="player-pick"
                  aria-pressed={sheet.offId === player.id}
                  onClick={() => onChange({ ...sheet, offId: player.id, onId: sheet.onId === player.id ? null : sheet.onId })}
                >
                  <VectorMark kind="player" id={player.id} name={player.name} size={28} />
                  {player.shirt_number ? <em>{player.shirt_number}</em> : null}
                  <span className="name">{player.name}</span>
                </button>
              ))}
              {replacing.map((player) => (
                <button
                  key={player.id}
                  type="button"
                  className="player-pick"
                  aria-pressed={sheet.offId === player.id}
                  onClick={() => onChange({ ...sheet, offId: player.id, onId: sheet.onId === player.id ? null : sheet.onId })}
                >
                  <VectorMark kind="player" id={player.id} name={player.name} size={28} />
                  {player.shirt_number ? <em>{player.shirt_number}</em> : null}
                  <span className="name">{player.name}</span>
                  <em>Sent off</em>
                </button>
              ))}
            </div>
            <p className="side-label">Coming on</p>
            <div className="pick-list">
              {bench.length === 0 ? <p className="empty">No substitutes left on the bench.</p> : null}
              {bench.map((player) => (
                <button
                  key={player.id}
                  type="button"
                  className="player-pick"
                  aria-pressed={sheet.onId === player.id}
                  onClick={() => onChange({ ...sheet, onId: player.id })}
                >
                  <VectorMark kind="player" id={player.id} name={player.name} size={28} />
                  {player.shirt_number ? <em>{player.shirt_number}</em> : null}
                  <span className="name">{player.name}</span>
                </button>
              ))}
            </div>
            <p className="muted">Anyone who comes off can come back on. Pick a sent-off player here to bring a substitute on in their place.</p>
            <label>
              Time
              <input
                inputMode="numeric"
                value={sheet.timeEdited ? sheet.minute : formatClock(secondsNow)}
                onChange={(event) => onChange({ ...sheet, minute: event.target.value, timeEdited: true })}
              />
            </label>
            <button className="whistle" type="submit" disabled={busy}>
              {busy ? <Spinner /> : null}
              {busy ? "Saving" : "Substitute"}
            </button>
            <button type="button" className="ghost wide" onClick={() => onChange({ teamId: sheet.teamId, step: "menu" })}>
              Back
            </button>
          </form>
        ) : null}
      </div>
    </div>
  )
}

function TickingClock({
  status,
  phaseStartedAt,
  half,
  extra,
  pausedAt,
  played,
  stoppage,
}: {
  status: string
  phaseStartedAt: string | null
  half: number
  extra: number
  pausedAt: string | null
  played: number | null
  stoppage: number
}) {
  const clock = useClock(status, phaseStartedAt, half, extra, pausedAt, played)
  const paused = Boolean(pausedAt)
  return (
    <p className={paused ? "clock paused" : "clock"}>
      {paused ? `Paused ${clock.label}` : clock.label}
      {stoppage > 0 ? <span className="stoppage">+{stoppage}</span> : null}
    </p>
  )
}

function LiveMilestone({
  status,
  phaseStartedAt,
  half,
  extra,
  pausedAt,
  played,
  firstAdded,
  secondAdded,
  halfColumn,
  fullColumn,
  hidden,
  busy,
  draft,
  onDraft,
  onHide,
  onCall,
  onAdd,
}: {
  status: string
  phaseStartedAt: string | null
  half: number
  extra: number
  pausedAt: string | null
  played: number | null
  firstAdded: number | null | undefined
  secondAdded: number | null | undefined
  halfColumn: boolean
  fullColumn: boolean
  hidden: string | null
  busy: boolean
  draft: string
  onDraft: (value: string) => void
  onHide: (kind: "half-choice" | "half-call" | "full-choice" | "full-call") => void
  onCall: () => void
  onAdd: (event: FormEvent) => void
}) {
  const clock = useClock(status, phaseStartedAt, half, extra, pausedAt, played)
  const milestone = matchMilestone(status, clock.seconds, half, firstAdded, secondAdded)
  const ready = milestone != null && (milestone.startsWith("half") ? halfColumn : fullColumn)
  if (!ready || !milestone || hidden === milestone) return null
  return (
    <MilestoneDialog
      kind={milestone}
      label={clock.label}
      busy={busy}
      draft={draft}
      onDraft={onDraft}
      onClose={() => onHide(milestone)}
      onCall={onCall}
      onAdd={onAdd}
    />
  )
}

function WhistleConfirm({
  status,
  phaseStartedAt,
  half,
  extra,
  pausedAt,
  played,
  busy,
  onCancel,
  onConfirm,
}: {
  status: string
  phaseStartedAt: string | null
  half: number
  extra: number
  pausedAt: string | null
  played: number | null
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const clock = useClock(status, phaseStartedAt, half, extra, pausedAt, played)
  const copy = whistleCopy(status, clock.label, formatClock(half * 60))
  return (
    <ConfirmDialog
      title={copy.title}
      body={copy.body}
      confirmLabel={copy.confirm}
      busy={busy}
      danger={false}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}

function useClock(
  status: string,
  phaseStartedAt: string | null,
  half: number,
  extra: number,
  pausedAt: string | null,
  playedSeconds: number | null,
) {
  const [now, setNow] = useState(() => Date.now())
  const running = openPlay(status, pausedAt)
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [running])
  const seconds = clockSeconds(status, phaseStartedAt, half, extra, pausedAt, now, playedSeconds)
  return { minute: Math.min(150, Math.floor(seconds / 60)), label: formatClock(seconds), seconds }
}

function whistleCopy(status: string, label: string, restart: string) {
  switch (status) {
    case "scheduled":
      return {
        title: "Kick off?",
        body: "The whistle starts the clock. Each side uses the players in the starting side.",
        confirm: "Kick off",
      }
    case "first_half":
      return {
        title: "Call half time?",
        body: `Half time is recorded at ${label}. The second half kicks off at ${restart}.`,
        confirm: "Call half time",
      }
    case "halftime":
      return {
        title: "Kick off the second half?",
        body: `The clock starts at ${restart}. Half time stays at ${label}.`,
        confirm: "Kick off",
      }
    case "second_half":
      return {
        title: "Call full time?",
        body: `The match ends at ${label}.`,
        confirm: "Call full time",
      }
    default:
      return { title: "Move the match on?", body: "This blows the next whistle.", confirm: "Whistle" }
  }
}

function namedIds(value: number[] | null | undefined) {
  if (!Array.isArray(value)) return null
  const ids = value.filter((id) => Number.isInteger(id))
  return ids.length ? ids : null
}

function MilestoneDialog({
  kind,
  label,
  busy,
  draft,
  onDraft,
  onCall,
  onAdd,
  onClose,
}: {
  kind: "half-choice" | "half-call" | "full-choice" | "full-call"
  label: string
  busy: boolean
  draft: string
  onDraft: (value: string) => void
  onCall: () => void
  onAdd: (event: FormEvent) => void
  onClose: () => void
}) {
  const half = kind.startsWith("half")
  const callOnly = kind === "half-call" || kind === "full-call"
  const titleId = "milestone-title"
  return (
    <div className="dialog-back" role="presentation" onClick={() => { if (!busy) onClose() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{half ? "Half time" : "Full time"}</h2>
        <p className="clock">{label}</p>
        <p>
          {callOnly
            ? half
              ? "Extra time is played. Call half time and the clock stops."
              : "Extra time is played. Call full time and the clock stops."
            : half
              ? "Call half time, or add extra time. The clock keeps running either way until you call it."
              : "Call full time, or add extra time. The clock keeps running either way until you call it."}
        </p>
        <button className="go-btn" type="button" disabled={busy} onClick={onCall}>
          {busy ? "Working" : half ? "Call half time" : "Call full time"}
        </button>
        {callOnly ? null : (
          <form className="form" onSubmit={onAdd}>
            <label>
              Extra time (min)
              <input
                type="number"
                min={0}
                max={30}
                step={1}
                inputMode="numeric"
                value={draft}
                onChange={(event) => onDraft(event.target.value)}
              />
            </label>
            <button className="secondary" type="submit" disabled={busy}>
              Done
            </button>
          </form>
        )}
        <button type="button" className="ghost wide" disabled={busy} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

type TimelineRow =
  | { key: string; seconds: number; rank: number; kind: "mark"; label: string }
  | { key: string; seconds: number; rank: number; kind: "event"; event: EventRow }

function matchTimeline(match: MatchRow, events: EventRow[], halfMinutes: number): TimelineRow[] {
  const rows: TimelineRow[] = [{ key: "kickoff", seconds: 0, rank: 0, kind: "mark", label: "Kick off" }]
  const halfLength = Math.max(0, halfMinutes) * 60
  const halfAt =
    typeof match.half_seconds === "number" ? match.half_seconds : match.status === "halftime" ? (match.played_seconds ?? null) : null
  const fullAt =
    typeof match.full_seconds === "number"
      ? match.full_seconds
      : match.status === "finished" && (match.played_seconds ?? 0) > 0
        ? (match.played_seconds ?? null)
        : null
  if ((match.first_added ?? 0) > 0) {
    rows.push({
      key: "extra-first",
      seconds: typeof match.first_added_at === "number" ? match.first_added_at : halfLength,
      rank: 1,
      kind: "mark",
      label: `Extra time +${match.first_added}`,
    })
  }
  if (halfAt != null) rows.push({ key: "halftime", seconds: halfAt, rank: 2, kind: "mark", label: "Half time" })
  if (halfAt != null && match.status !== "first_half" && match.status !== "halftime" && match.status !== "scheduled") {
    rows.push({ key: "second", seconds: halfLength, rank: 3, kind: "mark", label: "Kick off second half" })
  }
  if ((match.second_added ?? 0) > 0) {
    rows.push({
      key: "extra-second",
      seconds: typeof match.second_added_at === "number" ? match.second_added_at : halfLength * 2,
      rank: 4,
      kind: "mark",
      label: `Extra time +${match.second_added}`,
    })
  }
  if (fullAt != null) rows.push({ key: "fulltime", seconds: fullAt, rank: 5, kind: "mark", label: "Full time" })
  for (const event of events) {
    const seconds = typeof event.clock_seconds === "number" ? event.clock_seconds : (event.minute ?? 0) * 60
    rows.push({
      key: `event-${event.id}`,
      seconds,
      rank: inSecondHalf(event, match, halfAt) ? 4 : 1,
      kind: "event",
      event,
    })
  }
  return rows.sort((a, b) => a.rank - b.rank || a.seconds - b.seconds)
}

function inSecondHalf(event: EventRow, match: MatchRow, halfAt: number | null) {
  const started =
    match.second_started_at ??
    (match.status === "second_half" || match.status === "finished" ? (match.phase_started_at ?? null) : null)
  if (started && event.created_at) return event.created_at >= started
  const seconds = typeof event.clock_seconds === "number" ? event.clock_seconds : (event.minute ?? 0) * 60
  return halfAt != null && seconds > halfAt
}

const MatchTimeline = memo(function MatchTimeline({
  rows,
  homeTeamId,
  names,
  abandoned,
  reason,
}: {
  rows: TimelineRow[]
  homeTeamId: number
  names: Map<number, string>
  abandoned: boolean
  reason: string | null
}) {
  return (
    <section className="timeline" aria-label="Match timeline">
      {rows.length === 0 ? <p className="timeline-empty">No goals, cards, or substitutions.</p> : null}
      <ol>
        {rows.map((row) => {
          const stamp = formatClock(row.seconds)
          if (row.kind === "mark") {
            return (
              <li key={row.key} className="mark">
                <div className="event blank" />
                <span className="minute">{stamp}</span>
                <div className="event">
                  <span className="event-copy">
                    <strong>{row.label}</strong>
                  </span>
                </div>
                <span className="sr-only">
                  {stamp} {row.label}
                </span>
              </li>
            )
          }
          const event = row.event
          const side = event.team_id === homeTeamId ? "home" : "away"
          const name = names.get(event.player_id) ?? "Player"
          const label = timelineLabel(event.kind, event, names)
          return (
            <li key={row.key} className={side}>
              <div className={side === "home" ? "event" : "event blank"}>
                {side === "home" ? <TimelineFact event={event} names={names} side="home" /> : null}
              </div>
              <span className="minute">{stamp}</span>
              <div className={side === "away" ? "event" : "event blank"}>
                {side === "away" ? <TimelineFact event={event} names={names} side="away" /> : null}
              </div>
              <span className="sr-only">
                {stamp} {name}. {label}
              </span>
            </li>
          )
        })}
      </ol>
      {abandoned ? (
        <p className="timeline-reason">
          <strong>Abandoned</strong>
          <span>{reason?.trim() || "This match was closed before full time."}</span>
        </p>
      ) : null}
    </section>
  )
})

function TimelineFact({ event, names, side }: { event: EventRow; names: Map<number, string>; side: "home" | "away" }) {
  const icon = <EventIcon kind={event.kind} />
  const copy = (
    <span className="event-copy">
      <strong>{names.get(event.player_id) ?? "Player"}</strong>
      <span>{timelineLabel(event.kind, event, names)}</span>
    </span>
  )
  return (
    <>
      {side === "home" ? icon : null}
      {copy}
      {side === "away" ? icon : null}
    </>
  )
}

function EventIcon({ kind }: { kind: string }) {
  if (kind === "goal") {
    return (
      <svg className="event-icon" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8.25" fill="#f7faf8" />
        <path fill="#1b2830" d="M12 7.7 14.55 9.55l-.98 2.95H10.43L9.45 9.55 12 7.7z" />
        <path
          fill="none"
          stroke="#1b2830"
          strokeWidth="0.9"
          strokeLinejoin="round"
          d="M12 3.9v3.8M7.55 6.15l1.9 3.4M16.45 6.15l-1.9 3.4M5.7 12.2l3.55.35M18.3 12.2l-3.55.35M8.15 17.7l1.55-2.85M15.85 17.7l-1.55-2.85M12 20.05V14.7"
        />
      </svg>
    )
  }
  if (kind === "yellow") {
    return (
      <svg className="event-icon" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="7" y="2.5" width="10" height="19" rx="1.5" fill="#f0c14a" />
      </svg>
    )
  }
  if (kind === "red") {
    return (
      <svg className="event-icon" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="7" y="2.5" width="10" height="19" rx="1.5" fill="#e23b3b" />
      </svg>
    )
  }
  if (kind === "second_yellow") {
    return (
      <svg className="event-icon" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3.5" y="3" width="9" height="16" rx="1.3" fill="#f0c14a" />
        <rect x="11.5" y="5" width="9" height="16" rx="1.3" fill="#e23b3b" />
      </svg>
    )
  }
  if (kind === "substitution") {
    return (
      <svg className="event-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4.5 8.2h11" fill="none" stroke="#d9ffe6" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M12.6 5.2 16.2 8.2 12.6 11.2" fill="none" stroke="#d9ffe6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M19.5 15.8h-11" fill="none" stroke="#ffd4d4" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M11.4 12.8 7.8 15.8 11.4 18.8" fill="none" stroke="#ffd4d4" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  return (
    <svg className="event-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4" fill="#f7faf8" />
    </svg>
  )
}

function timelineLabel(kind: string, event: EventRow, names: Map<number, string>) {
  if (kind === "goal") {
    const assist = event.assist_player_id ? names.get(event.assist_player_id) : null
    return assist ? `Goal · assist ${assist}` : "Goal"
  }
  if (kind === "yellow") return "Yellow card"
  if (kind === "red") return "Red card"
  if (kind === "second_yellow") return "Second yellow"
  if (kind === "substitution") {
    const on = event.replacement_player_id ? names.get(event.replacement_player_id) : null
    return on ? `Substitution · ${on}` : "Substitution"
  }
  return kind
}

async function fetchMatch(matchId: number) {
  const detail = (await loadBoard(undefined, matchId)) as Detail
  if (!detail.matches.some((match) => match.id === matchId)) throw new Error("That fixture is not on the sheet.")
  return detail
}
