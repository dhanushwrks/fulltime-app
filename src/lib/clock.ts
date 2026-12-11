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
  if (!isLive(status)) return null
  return formatClock(clockSeconds(status, phaseStartedAt, halfMinutes, extraMinutes, pausedAt, now, playedSeconds))
}
