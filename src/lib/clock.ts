import { isLive, minuteOffset, PLAYING_PHASES } from "../../shared/match"

export function liveClock(
  status: string,
  phaseStartedAt: string | null | undefined,
  halfMinutes: number,
  extraMinutes: number,
  pausedAt: string | null | undefined,
  now = Date.now(),
) {
  if (!isLive(status)) return null
  let seconds = 0
  if (status === "halftime") seconds = Math.max(0, halfMinutes) * 60
  else if (status === "extra_halftime") seconds = (Math.max(0, halfMinutes) * 2 + Math.max(0, extraMinutes)) * 60
  else if (PLAYING_PHASES.has(status)) {
    const offset = minuteOffset(status, halfMinutes, extraMinutes) * 60
    const stamp = pausedAt ? Date.parse(pausedAt) : now
    const start = phaseStartedAt ? Date.parse(phaseStartedAt) : Number.NaN
    const elapsed =
      Number.isFinite(stamp) && Number.isFinite(start) ? Math.max(0, Math.floor((stamp - start) / 1000)) : 0
    seconds = offset + elapsed
  }
  const minutes = Math.floor(seconds / 60)
  const remain = seconds % 60
  return `${String(minutes).padStart(2, "0")}:${String(remain).padStart(2, "0")}`
}
