import { clockSeconds, formatClock, isLive } from "../../shared/match"

export function liveClock(
  status: string,
  phaseStartedAt: string | null | undefined,
  halfMinutes: number,
  extraMinutes: number,
  pausedAt: string | null | undefined,
  now = Date.now(),
  playedSeconds: number | null = null,
) {
  const seconds = clockSeconds(status, phaseStartedAt, halfMinutes, extraMinutes, pausedAt, now, playedSeconds)
  if (status === "finished") return seconds > 0 ? formatClock(seconds) : null
  if (!isLive(status)) return null
  return formatClock(seconds)
}
