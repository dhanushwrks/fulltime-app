import { teamCode, teamColor } from "../lib/badge"

export function TeamBadge({ name, size = 46 }: { name: string; size?: number }) {
  return (
    <span
      className="badge"
      style={{ background: teamColor(name), width: size, height: size, fontSize: size < 40 ? 11 : 13 }}
      aria-hidden="true"
    >
      {teamCode(name)}
    </span>
  )
}
