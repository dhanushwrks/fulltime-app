export const LIVE_PHASES = new Set([
  "first_half",
  "halftime",
  "second_half",
  "extra_first",
  "extra_halftime",
  "extra_second",
])

export const PLAYING_PHASES = new Set([
  "first_half",
  "second_half",
  "extra_first",
  "extra_second",
])

export function phaseLabel(status: string) {
  switch (status) {
    case "scheduled":
      return "Not started"
    case "first_half":
      return "First half"
    case "halftime":
      return "Half time"
    case "second_half":
      return "Second half"
    case "extra_first":
      return "Extra time"
    case "extra_halftime":
      return "Extra break"
    case "extra_second":
      return "Extra time"
    case "finished":
      return "Full time"
    case "abandoned":
      return "Abandoned"
    default:
      return status
  }
}

export function whistleLabel(status: string) {
  switch (status) {
    case "scheduled":
      return "Kick off"
    case "first_half":
      return "Call half time"
    case "halftime":
      return "Kick off second half"
    case "second_half":
      return "Call full time"
    case "extra_first":
      return "Break"
    case "extra_halftime":
      return "Restart"
    case "extra_second":
      return "Call full time"
    default:
      return ""
  }
}

export function nextPhase(status: string) {
  switch (status) {
    case "scheduled":
      return "first_half"
    case "first_half":
      return "halftime"
    case "halftime":
      return "second_half"
    case "second_half":
    case "extra_second":
      return "finished"
    case "extra_first":
      return "extra_halftime"
    case "extra_halftime":
      return "extra_second"
    default:
      return null
  }
}

export function phaseElapsedSeconds(
  phaseStartedAt: string | null | undefined,
  pausedAt: string | null | undefined,
  now = Date.now(),
) {
  const stamp = pausedAt ? Date.parse(pausedAt) : now
  const start = phaseStartedAt ? Date.parse(phaseStartedAt) : Number.NaN
  if (!Number.isFinite(stamp) || !Number.isFinite(start)) return 0
  return Math.max(0, Math.floor((stamp - start) / 1000))
}

export function formatClock(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(seconds / 60)
  const remain = seconds % 60
  return `${String(minutes).padStart(2, "0")}:${String(remain).padStart(2, "0")}`
}

export function clockSeconds(
  status: string,
  phaseStartedAt: string | null | undefined,
  halfMinutes: number,
  extraMinutes: number,
  pausedAt: string | null | undefined,
  now = Date.now(),
  playedSeconds: number | null = null,
) {
  const half = Math.max(0, halfMinutes)
  const extra = Math.max(0, extraMinutes)
  const banked = playedSeconds == null ? null : Math.max(0, playedSeconds)
  if (status === "halftime") return banked ?? half * 60
  if (status === "finished") return banked ?? 0
  if (status === "extra_halftime") return (half * 2 + extra) * 60
  if (!PLAYING_PHASES.has(status)) return 0
  const offset = status === "second_half" ? half * 60 : minuteOffset(status, half, extra) * 60
  return offset + phaseElapsedSeconds(phaseStartedAt, pausedAt, now)
}

export type Milestone = "half-choice" | "half-call" | "full-choice" | "full-call"

export function matchMilestone(
  status: string,
  totalSeconds: number,
  halfMinutes: number,
  firstAdded: number | null | undefined,
  secondAdded: number | null | undefined,
) {
  const half = Math.max(0, halfMinutes) * 60
  if (status === "first_half") {
    if (firstAdded == null) return totalSeconds >= half ? ("half-choice" as const) : null
    return totalSeconds >= half + Math.max(0, firstAdded) * 60 ? ("half-call" as const) : null
  }
  if (status === "second_half") {
    const due = half * 2
    if (secondAdded == null) return totalSeconds >= due ? ("full-choice" as const) : null
    return totalSeconds >= due + Math.max(0, secondAdded) * 60 ? ("full-call" as const) : null
  }
  return null
}

export function minuteOffset(status: string, halfMinutes: number, extraMinutes: number) {
  switch (status) {
    case "second_half":
      return halfMinutes
    case "extra_first":
      return halfMinutes * 2
    case "extra_second":
      return halfMinutes * 2 + extraMinutes
    default:
      return 0
  }
}

export function recordedSeconds(sent: number | null, minute: number, liveSeconds: number) {
  const live = Math.max(0, Math.floor(liveSeconds))
  const liveMinute = Math.min(150, Math.floor(live / 60))
  if (minute !== liveMinute) return Math.min(20000, minute * 60)
  if (sent != null && sent >= 0 && Math.floor(sent / 60) === minute && (sent > 0 || live === 0)) return Math.min(20000, sent)
  return Math.min(20000, live)
}

export function eventMinute(
  status: string,
  phaseStartedAt: string | null,
  halfMinutes: number,
  extraMinutes: number,
  now = Date.now(),
  pausedAt: string | null = null,
  playedSeconds: number | null = null,
) {
  return Math.min(
    150,
    Math.floor(clockSeconds(status, phaseStartedAt, halfMinutes, extraMinutes, pausedAt, now, playedSeconds) / 60),
  )
}

const EXTRA_EDIT_PHASES = new Set(["scheduled", "first_half", "halftime", "second_half"])

export function canEditExtra(status: string) {
  return EXTRA_EDIT_PHASES.has(status)
}

export function isLive(status: string) {
  return LIVE_PHASES.has(status)
}

export function isOver(status: string) {
  return status === "finished" || status === "abandoned"
}

export type TournamentPhase = "upcoming" | "inprogress" | "completed"

export function tournamentStatus(matches: Array<{ status: string }>): TournamentPhase {
  if (!matches.some((match) => match.status !== "scheduled")) return "upcoming"
  if (matches.some((match) => !isOver(match.status))) return "inprogress"
  return "completed"
}

export function openPlay(status: string, pausedAt: string | null | undefined) {
  return PLAYING_PHASES.has(status) && !pausedAt
}

export function substitutionsOpen(status: string, pausedAt?: string | null) {
  void pausedAt
  return isLive(status)
}

export function squadSize(playerCount: number | null | undefined, subCount: number | null | undefined) {
  return {
    starters: clampInt(playerCount, 1, 11, 11),
    subs: clampInt(subCount, 0, 12, 7),
  }
}

export type DeskPlayer = { id: number; shirt_number: number | null }

export type DeskEvent = {
  player_id: number
  team_id: number
  kind: string
  replacement_player_id?: number | null
}

export function orderSquad<T extends DeskPlayer>(players: T[]) {
  return [...players].sort((a, b) => {
    const aShirt = a.shirt_number ?? Number.MAX_SAFE_INTEGER
    const bShirt = b.shirt_number ?? Number.MAX_SAFE_INTEGER
    if (aShirt !== bShirt) return aShirt - bShirt
    return a.id - b.id
  })
}

export function startingIds(players: DeskPlayer[], limit: number, named: number[] | null | undefined) {
  const known = new Set(players.map((player) => player.id))
  if (named?.length) {
    const picked: number[] = []
    for (const id of named) {
      if (!known.has(id) || picked.includes(id)) continue
      picked.push(id)
      if (picked.length >= limit) break
    }
    if (picked.length) return picked
  }
  return orderSquad(players)
    .slice(0, limit)
    .map((player) => player.id)
}

export function pitchState(
  players: DeskPlayer[],
  teamId: number,
  events: DeskEvent[],
  starterLimit: number,
  named: number[] | null | undefined,
) {
  const starters = startingIds(players, starterLimit, named)
  const on = new Set(starters)
  const sentOff = new Set<number>()
  const replacedOff = new Set<number>()
  let substitutions = 0
  for (const event of events) {
    if (event.team_id !== teamId) continue
    if (event.kind === "red" || event.kind === "second_yellow") {
      sentOff.add(event.player_id)
      on.delete(event.player_id)
    } else if (event.kind === "substitution") {
      substitutions += 1
      const replacementId = event.replacement_player_id
      const replacementOk = replacementId != null && !sentOff.has(replacementId)
      if (sentOff.has(event.player_id)) {
        if (!replacedOff.has(event.player_id) && replacementOk) {
          replacedOff.add(event.player_id)
          on.add(replacementId)
        }
        continue
      }
      on.delete(event.player_id)
      if (replacementOk) on.add(replacementId)
    }
  }
  const ordered = orderSquad(players).map((player) => player.id)
  const bench = ordered.filter((id) => !on.has(id) && !sentOff.has(id))
  const toReplace = ordered.filter((id) => sentOff.has(id) && !replacedOff.has(id))
  return {
    starters,
    on,
    sentOff,
    bench,
    toReplace,
    substitutions,
    playingShort: toReplace.length > 0,
  }
}

export function storedCardKind(kind: "goal" | "yellow" | "red", playerId: number, events: DeskEvent[]) {
  if (kind !== "yellow") return kind
  const yellows = events.filter((event) => event.player_id === playerId && event.kind === "yellow").length
  return yellows >= 1 ? "second_yellow" : "yellow"
}

export function refuseCard(input: {
  status: string
  pausedAt: string | null
  playerId: number
  players: DeskPlayer[]
  events: DeskEvent[]
  teamId: number
  starterLimit: number
  named: number[] | null
}) {
  if (input.status === "abandoned") return "This match is abandoned"
  if (input.status === "finished") return "This match is already over"
  if (!PLAYING_PHASES.has(input.status)) return "The whistle has this match stopped"
  if (input.pausedAt) return "The clock is paused"
  const pitch = pitchState(input.players, input.teamId, input.events, input.starterLimit, input.named)
  if (pitch.sentOff.has(input.playerId)) return "That player has been sent off"
  if (!pitch.on.has(input.playerId)) return "That player is not on the pitch"
  return null
}

export function refuseSub(input: {
  status: string
  pausedAt: string | null
  offId: number
  onId: number
  players: DeskPlayer[]
  events: DeskEvent[]
  teamId: number
  starterLimit: number
  named: number[] | null
}) {
  if (input.status === "abandoned") return "This match is abandoned"
  if (input.status === "finished") return "This match is already over"
  if (!substitutionsOpen(input.status, input.pausedAt)) return "Substitutions are only during the match"
  if (input.offId === input.onId) return "Pick two different players"
  const pitch = pitchState(input.players, input.teamId, input.events, input.starterLimit, input.named)
  const replacing = pitch.toReplace.includes(input.offId)
  if (pitch.sentOff.has(input.offId) && !replacing) return "That player has already been replaced"
  if (!replacing && !pitch.on.has(input.offId)) return "That player is not on the pitch"
  if (pitch.sentOff.has(input.onId)) return "A sent-off player cannot come back on"
  if (pitch.on.has(input.onId)) return "That player is already on the pitch"
  if (!pitch.bench.includes(input.onId)) return "Pick a player from the bench"
  return null
}

function clampInt(value: number | null | undefined, min: number, max: number, fallback: number) {
  if (typeof value !== "number" || !Number.isInteger(value)) return fallback
  if (value < min || value > max) return fallback
  return value
}
