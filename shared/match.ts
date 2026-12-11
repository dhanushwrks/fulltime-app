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
    default:
      return status
  }
}

export function whistleLabel(status: string, extraMinutes: number) {
  switch (status) {
    case "scheduled":
      return "Kick off"
    case "first_half":
      return "Half time"
    case "halftime":
      return "Second half"
    case "second_half":
      return extraMinutes > 0 ? "Extra time" : "Full time"
    case "extra_first":
      return "Break"
    case "extra_halftime":
      return "Restart"
    case "extra_second":
      return "Full time"
    default:
      return ""
  }
}

export function nextPhase(status: string, extraMinutes: number) {
  switch (status) {
    case "scheduled":
      return "first_half"
    case "first_half":
      return "halftime"
    case "halftime":
      return "second_half"
    case "second_half":
      return extraMinutes > 0 ? "extra_first" : "finished"
    case "extra_first":
      return "extra_halftime"
    case "extra_halftime":
      return "extra_second"
    case "extra_second":
      return "finished"
    default:
      return null
  }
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

export function eventMinute(
  status: string,
  phaseStartedAt: string | null,
  halfMinutes: number,
  extraMinutes: number,
  now = Date.now(),
) {
  const offset = minuteOffset(status, halfMinutes, extraMinutes)
  if (!phaseStartedAt) return offset
  const elapsed = Math.max(0, Math.floor((now - Date.parse(phaseStartedAt)) / 60000))
  return Math.min(150, offset + elapsed)
}

const EXTRA_EDIT_PHASES = new Set(["scheduled", "first_half", "halftime", "second_half"])

export function canEditExtra(status: string) {
  return EXTRA_EDIT_PHASES.has(status)
}

export function isLive(status: string) {
  return LIVE_PHASES.has(status)
}
