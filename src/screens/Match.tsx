import { useEffect, useState, type FormEvent } from "react"
import { Link, useParams } from "react-router-dom"
import { Console } from "../components/Console"
import { TeamBadge } from "../components/TeamBadge"
import { VectorMark } from "../components/VectorMark"
import { adminCall, loadBoard } from "../lib/api"
import { useSession } from "../lib/session"
import { supabase } from "../lib/supabase"
import {
  canEditExtra,
  eventMinute,
  isLive,
  isOver,
  openPlay,
  orderSquad,
  phaseLabel,
  pitchState,
  squadSize,
  substitutionsOpen,
  whistleLabel,
  type DeskEvent,
} from "../../shared/match"

type Player = { id: number; name: string; shirt_number: number | null; team_id: number }
type Team = { id: number; name: string; players: Player[] }
type MatchRow = {
  id: number
  round: number
  status: string
  extra_minutes?: number
  phase_started_at?: string | null
  paused_at?: string | null
  home_xi?: number[] | null
  away_xi?: number[] | null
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
  replacement_player_id?: number | null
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

export function MatchPage() {
  const { id } = useParams()
  const matchId = Number(id)
  const { isAdmin } = useSession()
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [extraDraft, setExtraDraft] = useState("0")
  const [armAbandon, setArmAbandon] = useState(false)
  const match = detail?.matches.find((row) => row.id === matchId)
  const half = detail?.tournament.half_minutes ?? 45
  const extra = match?.extra_minutes ?? detail?.tournament.extra_minutes ?? 0
  const minute = useClock(match?.status ?? "scheduled", match?.phase_started_at ?? null, half, extra, match?.paused_at ?? null)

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

  useEffect(() => {
    if (!match) return
    setExtraDraft(String(match.extra_minutes ?? 0))
    setArmAbandon(false)
  }, [match?.id, match?.extra_minutes, match?.status])

  async function run(payload: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    try {
      await adminCall(payload)
      const next = await fetchMatch(matchId)
      setDetail(next)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save")
      return false
    } finally {
      setBusy(false)
    }
  }

  function saveExtra(event: FormEvent) {
    event.preventDefault()
    const extraMinutes = Number(extraDraft)
    if (!Number.isInteger(extraMinutes) || extraMinutes < 0 || extraMinutes > 30) {
      setError("Extra time must be 0–30 minutes")
      return
    }
    run({ action: "setMatchExtra", matchId, extraMinutes })
  }

  if (error && !detail) return <p className="error">{error}</p>
  if (!detail || !match) {
    if (detail && !match) return <p className="error">That fixture is not on the sheet.</p>
    return <p className="muted">Loading match…</p>
  }

  const events = detail.events.filter((event) => event.match_id === match.id)
  const notes = [...events].sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0) || a.id - b.id)
  const home = detail.teams.find((team) => team.id === match.home_team_id)
  const away = detail.teams.find((team) => team.id === match.away_team_id)
  const names = new Map(detail.teams.flatMap((team) => team.players.map((player) => [player.id, player.name])))
  const limits = squadSize(detail.tournament.player_count, detail.tournament.sub_count)
  const homePitch = pitchState(home?.players ?? [], match.home_team_id, events, limits.starters, namedIds(match.home_xi))
  const awayPitch = pitchState(away?.players ?? [], match.away_team_id, events, limits.starters, namedIds(match.away_xi))
  const editingExtra = isAdmin && canEditExtra(match.status)
  const over = isOver(match.status)
  const paused = Boolean(match.paused_at)
  const scoring = openPlay(match.status, match.paused_at)
  const stopping = substitutionsOpen(match.status, match.paused_at)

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
      {isLive(match.status) ? <p className={paused ? "clock paused" : "clock"}>{paused ? `Paused ${minute}'` : `${minute}'`}</p> : null}
      <div className="scoreboard">
        <div>
          <strong>{match.score.home}</strong>
          <span className="who">
            <TeamBadge name={match.home?.name ?? "Home"} size={36} />
            <span className="name">{match.home?.name ?? "Home"}</span>
          </span>
        </div>
        <div>
          <strong>{match.score.away}</strong>
          <span className="who">
            <TeamBadge name={match.away?.name ?? "Away"} size={36} />
            <span className="name">{match.away?.name ?? "Away"}</span>
          </span>
        </div>
      </div>
      {homePitch.playingShort || awayPitch.playingShort ? (
        <p className="short">
          {[homePitch.playingShort ? `${match.home?.name ?? "Home"} playing short` : "", awayPitch.playingShort ? `${match.away?.name ?? "Away"} playing short` : ""]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}

      {editingExtra ? (
        <form className="form" onSubmit={saveExtra}>
          <label>
            Extra time (min)
            <input
              type="number"
              min={0}
              max={30}
              step={1}
              inputMode="numeric"
              value={extraDraft}
              onChange={(event) => setExtraDraft(event.target.value)}
            />
          </label>
          <p className="muted">
            0 means no extra time. You can change this during the match, including the second half, until extra time starts. Save it before the next whistle.
          </p>
          <button className="secondary" type="submit" disabled={busy}>
            Save extra time
          </button>
        </form>
      ) : (match.extra_minutes ?? 0) > 0 ? (
        <p className="muted">Extra time {match.extra_minutes} min</p>
      ) : null}

      {isAdmin && !over ? (
        <div className="whistle-block">
          <p className="kicker">Referee's whistle</p>
          <button className="whistle" type="button" disabled={busy} onClick={() => run({ action: "whistle", matchId: match.id })}>
            {whistleLabel(match.status, extra)}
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
          <button
            className="ghost wide danger"
            type="button"
            disabled={busy}
            onClick={() => {
              if (!armAbandon) {
                setArmAbandon(true)
                return
              }
              run({ action: "abandon", matchId: match.id })
            }}
          >
            {armAbandon ? "Confirm abandon" : "Abandon match"}
          </button>
        </div>
      ) : null}

      {isAdmin && events.length > 0 ? (
        <button className="ghost wide" type="button" disabled={busy} onClick={() => run({ action: "undoEvent", matchId: match.id })}>
          Undo last note
        </button>
      ) : null}

      <h2>Notes</h2>
      {notes.length === 0 ? <p className="empty">No goals, cards, or substitutions yet.</p> : null}
      <ul className="notes">
        {notes.map((event) => (
          <li key={event.id}>
            <b className={event.kind}>{eventLabel(event.kind)}</b>
            <VectorMark kind="player" id={event.player_id} name={names.get(event.player_id) ?? "Player"} size={28} />
            <span className={event.kind === "substitution" ? "label wrap" : "label"}>{eventText(event, names)}</span>
            <em>{event.minute == null ? "" : `${event.minute}'`}</em>
          </li>
        ))}
      </ul>

      <TeamBlock
        title={home?.name ?? match.home?.name ?? "Home"}
        team={home}
        teamId={match.home_team_id}
        pitch={homePitch}
        events={events}
        isAdmin={isAdmin}
        busy={busy}
        scheduled={match.status === "scheduled"}
        over={over}
        minute={minute}
        starterLimit={limits.starters}
        subsLeft={Math.max(0, limits.subs - homePitch.substitutions)}
        canScore={scoring}
        canSub={stopping}
        onLineup={(ids) => run({ action: "setLineup", matchId: match.id, teamId: match.home_team_id, playerIds: ids })}
        onEvent={(player, kind, at) =>
          run({ action: "recordEvent", matchId: match.id, playerId: player.id, teamId: player.team_id, kind, minute: at })
        }
        onSub={(offId, onId, at) =>
          run({
            action: "substitute",
            matchId: match.id,
            playerId: offId,
            replacementId: onId,
            teamId: match.home_team_id,
            minute: at,
          })
        }
      />
      <TeamBlock
        title={away?.name ?? match.away?.name ?? "Away"}
        team={away}
        teamId={match.away_team_id}
        pitch={awayPitch}
        events={events}
        isAdmin={isAdmin}
        busy={busy}
        scheduled={match.status === "scheduled"}
        over={over}
        minute={minute}
        starterLimit={limits.starters}
        subsLeft={Math.max(0, limits.subs - awayPitch.substitutions)}
        canScore={scoring}
        canSub={stopping}
        onLineup={(ids) => run({ action: "setLineup", matchId: match.id, teamId: match.away_team_id, playerIds: ids })}
        onEvent={(player, kind, at) =>
          run({ action: "recordEvent", matchId: match.id, playerId: player.id, teamId: player.team_id, kind, minute: at })
        }
        onSub={(offId, onId, at) =>
          run({
            action: "substitute",
            matchId: match.id,
            playerId: offId,
            replacementId: onId,
            teamId: match.away_team_id,
            minute: at,
          })
        }
      />
    </section>
    </Console>
  )
}

function TeamBlock({
  title,
  team,
  pitch,
  events,
  isAdmin,
  busy,
  scheduled,
  over,
  minute,
  starterLimit,
  subsLeft,
  canScore,
  canSub,
  onLineup,
  onEvent,
  onSub,
}: {
  title: string
  team: Team | undefined
  teamId: number
  pitch: Pitch
  events: EventRow[]
  isAdmin: boolean
  busy: boolean
  scheduled: boolean
  over: boolean
  minute: number
  starterLimit: number
  subsLeft: number
  canScore: boolean
  canSub: boolean
  onLineup: (ids: number[]) => Promise<boolean>
  onEvent: (player: Player, kind: "goal" | "yellow" | "red", minute: number) => Promise<boolean>
  onSub: (offId: number, onId: number, minute: number) => Promise<boolean>
}) {
  const players = team?.players ?? []
  const byId = new Map(players.map((player) => [player.id, player]))
  return (
    <>
      <h2 className="with-mark">
        <TeamBadge name={title} size={28} />
        <span>{title}</span>
      </h2>
      {players.length === 0 ? <p className="empty">No players on this side yet.</p> : null}
      {isAdmin && scheduled && players.length > 0 ? (
        <SidePicker players={players} starters={pitch.starters} limit={starterLimit} busy={busy} onSave={onLineup} />
      ) : (
        <PitchLists players={players} byId={byId} pitch={pitch} hideOnPitch={isAdmin && !scheduled && !over} />
      )}
      {pitch.playingShort ? <p className="short">Playing short · {pitch.on.size} on the pitch</p> : null}
      {isAdmin && !scheduled && !over && players.length > 0 ? (
        <RefereeActs
          byId={byId}
          pitch={pitch}
          events={events}
          busy={busy}
          minute={minute}
          subsLeft={subsLeft}
          canScore={canScore}
          canSub={canSub}
          onEvent={onEvent}
          onSub={onSub}
        />
      ) : null}
    </>
  )
}

function PitchLists({
  players,
  byId,
  pitch,
  hideOnPitch,
}: {
  players: Player[]
  byId: Map<number, Player>
  pitch: Pitch
  hideOnPitch?: boolean
}) {
  if (players.length === 0) return null
  const on = orderSquad(players).filter((player) => pitch.on.has(player.id))
  const bench = pitch.bench.map((id) => byId.get(id)).filter((player): player is Player => Boolean(player))
  const sent = orderSquad(players).filter((player) => pitch.sentOff.has(player.id))
  return (
    <>
      {hideOnPitch ? null : (
        <>
          <p className="side-label">On the pitch</p>
          <PlayerList players={on} empty="Nobody is on the pitch." />
        </>
      )}
      {sent.length > 0 ? (
        <>
          <p className="side-label">Sent off</p>
          <PlayerList players={sent} tag="Off" />
        </>
      ) : null}
      {bench.length > 0 ? (
        <>
          <p className="side-label">Bench</p>
          <PlayerList players={bench} />
        </>
      ) : null}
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

function SidePicker({
  players,
  starters,
  limit,
  busy,
  onSave,
}: {
  players: Player[]
  starters: number[]
  limit: number
  busy: boolean
  onSave: (ids: number[]) => Promise<boolean>
}) {
  const signature = starters.join(",")
  const [ids, setIds] = useState(starters)
  useEffect(() => {
    setIds(signature === "" ? [] : signature.split(",").map(Number))
  }, [signature])
  const cap = Math.min(11, Math.max(1, limit))
  return (
    <form
      className="form"
      onSubmit={async (event) => {
        event.preventDefault()
        await onSave(ids)
      }}
    >
      <p className="muted">
        {ids.length} of {cap} starting. Lowest shirt numbers start if you don't name the side.
      </p>
      <div className="checks">
        {orderSquad(players).map((player) => (
          <label key={player.id}>
            <input
              type="checkbox"
              checked={ids.includes(player.id)}
              onChange={() =>
                setIds((current) => {
                  if (current.includes(player.id)) return current.filter((id) => id !== player.id)
                  if (current.length >= cap) return current
                  return [...current, player.id]
                })
              }
            />
            <span className="who">
              <VectorMark kind="player" id={player.id} name={player.name} size={28} />
              {player.shirt_number ? <em>{player.shirt_number}</em> : null}
              <span className="name">{player.name}</span>
            </span>
          </label>
        ))}
      </div>
      <button className="secondary" type="submit" disabled={busy || ids.length < 1}>
        Name the side
      </button>
    </form>
  )
}

function RefereeActs({
  byId,
  pitch,
  events,
  busy,
  minute,
  subsLeft,
  canScore,
  canSub,
  onEvent,
  onSub,
}: {
  byId: Map<number, Player>
  pitch: Pitch
  events: DeskEvent[]
  busy: boolean
  minute: number
  subsLeft: number
  canScore: boolean
  canSub: boolean
  onEvent: (player: Player, kind: "goal" | "yellow" | "red", minute: number) => Promise<boolean>
  onSub: (offId: number, onId: number, minute: number) => Promise<boolean>
}) {
  const [sheet, setSheet] = useState<{ player: Player; kind: "goal" | "yellow" | "red"; minute: string } | null>(null)
  const [offId, setOffId] = useState("")
  const [onId, setOnId] = useState("")
  const [subMinute, setSubMinute] = useState(String(minute))
  useEffect(() => {
    setSubMinute(String(minute))
  }, [minute])
  const onPitch = [...pitch.on].map((id) => byId.get(id)).filter((player): player is Player => Boolean(player))
  const bench = pitch.bench.map((id) => byId.get(id)).filter((player): player is Player => Boolean(player))
  const orderedOn = orderSquad(onPitch)
  const secondYellow = sheet?.kind === "yellow" && events.some((event) => event.player_id === sheet.player.id && event.kind === "yellow")

  return (
    <>
      <p className="side-label">Record</p>
      <ul className="players">
        {orderedOn.map((player) => (
          <li key={player.id}>
            <span className="who">
              <VectorMark kind="player" id={player.id} name={player.name} size={28} />
              {player.shirt_number ? <em>{player.shirt_number}</em> : null}
              <span className="name">{player.name}</span>
            </span>
            <span className="acts">
              <button type="button" disabled={busy || !canScore} onClick={() => setSheet({ player, kind: "goal", minute: String(minute) })}>
                Goal
              </button>
              <button
                type="button"
                className="yellow"
                disabled={busy || !canScore}
                onClick={() => setSheet({ player, kind: "yellow", minute: String(minute) })}
              >
                Y
              </button>
              <button
                type="button"
                className="red"
                disabled={busy || !canScore}
                onClick={() => setSheet({ player, kind: "red", minute: String(minute) })}
              >
                R
              </button>
            </span>
          </li>
        ))}
      </ul>
      {sheet ? (
        <form
          className="form sheet"
          onSubmit={async (event) => {
            event.preventDefault()
            const at = Number(sheet.minute)
            if (!Number.isInteger(at) || at < 0 || at > 150) return
            const saved = await onEvent(sheet.player, sheet.kind, at)
            if (saved) setSheet(null)
          }}
        >
          <p className="muted">
            {sheet.kind === "goal" ? "Goal" : secondYellow ? "Second yellow" : sheet.kind === "yellow" ? "Yellow" : "Red"} · {sheet.player.name}
          </p>
          {secondYellow ? <p className="short">A second yellow sends this player off. They cannot be replaced.</p> : null}
          {sheet.kind === "red" ? <p className="short">A straight red sends this player off. The side plays short.</p> : null}
          <label>
            Minute
            <input inputMode="numeric" value={sheet.minute} onChange={(event) => setSheet({ ...sheet, minute: event.target.value })} />
          </label>
          <button className="whistle" type="submit" disabled={busy}>
            Save {sheet.kind === "goal" ? "goal" : secondYellow ? "second yellow" : sheet.kind === "yellow" ? "yellow" : "red"}
          </button>
          <button className="ghost wide" type="button" onClick={() => setSheet(null)}>
            Cancel
          </button>
        </form>
      ) : null}

      <p className="side-label">Substitution · {subsLeft} left</p>
      {canSub ? (
        <form
          className="form sheet"
          onSubmit={async (event) => {
            event.preventDefault()
            const at = Number(subMinute)
            if (!offId || !onId || !Number.isInteger(at) || at < 0 || at > 150) return
            const saved = await onSub(Number(offId), Number(onId), at)
            if (saved) {
              setOffId("")
              setOnId("")
            }
          }}
        >
          <label>
            Off
            <select value={offId} onChange={(event) => setOffId(event.target.value)}>
              <option value="">Player on the pitch</option>
              {orderedOn.map((player) => (
                <option key={player.id} value={player.id}>
                  {player.shirt_number ? `${player.shirt_number} ` : ""}
                  {player.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            On
            <select value={onId} onChange={(event) => setOnId(event.target.value)}>
              <option value="">Substitute</option>
              {orderSquad(bench).map((player) => (
                <option key={player.id} value={player.id}>
                  {player.shirt_number ? `${player.shirt_number} ` : ""}
                  {player.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Minute
            <input inputMode="numeric" value={subMinute} onChange={(event) => setSubMinute(event.target.value)} />
          </label>
          <button className="secondary" type="submit" disabled={busy || subsLeft < 1}>
            Substitute
          </button>
        </form>
      ) : (
        <p className="muted">Substitutions wait until the whistle stops play.</p>
      )}
    </>
  )
}

function useClock(
  status: string,
  phaseStartedAt: string | null,
  half: number,
  extra: number,
  pausedAt: string | null,
) {
  const [now, setNow] = useState(() => Date.now())
  const running = openPlay(status, pausedAt)
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [running])
  return eventMinute(status, phaseStartedAt, half, extra, now, pausedAt)
}

function namedIds(value: number[] | null | undefined) {
  if (!Array.isArray(value)) return null
  const ids = value.filter((id) => Number.isInteger(id))
  return ids.length ? ids : null
}

function eventLabel(kind: string) {
  switch (kind) {
    case "goal":
      return "Goal"
    case "yellow":
      return "Yellow"
    case "red":
      return "Red"
    case "second_yellow":
      return "Second yellow"
    case "substitution":
      return "Sub"
    default:
      return kind
  }
}

function eventText(event: EventRow, names: Map<number, string>) {
  const name = names.get(event.player_id) ?? "Player"
  if (event.kind !== "substitution") return name
  const on = event.replacement_player_id ? (names.get(event.replacement_player_id) ?? "Player") : "Player"
  return `${name} off, ${on} on`
}

async function fetchMatch(matchId: number) {
  const list = await loadBoard()
  for (const tournament of list.tournaments as Array<{ id: number }>) {
    const detail = (await loadBoard(tournament.id)) as Detail
    if (detail.matches.some((match) => match.id === matchId)) return detail
  }
  throw new Error("That fixture is not on the sheet.")
}
