export type Standing = {
  id: number
  name: string
  played: number
  won: number
  drawn: number
  lost: number
  gf: number
  ga: number
  gd: number
  points: number
}

type Side = { home: number; away: number }

type PlayedMatch = {
  status: string
  home_team_id: number
  away_team_id: number
  score: Side
}

type TeamName = { id: number; name: string }

export function standings(teams: TeamName[], matches: PlayedMatch[]): Standing[] {
  const rows = new Map<number, Standing>()
  for (const team of teams) {
    rows.set(team.id, {
      id: team.id,
      name: team.name,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      gf: 0,
      ga: 0,
      gd: 0,
      points: 0,
    })
  }
  for (const match of matches) {
    if (match.status !== "finished") continue
    const home = rows.get(match.home_team_id)
    const away = rows.get(match.away_team_id)
    if (!home || !away) continue
    home.played += 1
    away.played += 1
    home.gf += match.score.home
    home.ga += match.score.away
    away.gf += match.score.away
    away.ga += match.score.home
    if (match.score.home > match.score.away) {
      home.won += 1
      away.lost += 1
    } else if (match.score.home < match.score.away) {
      away.won += 1
      home.lost += 1
    } else {
      home.drawn += 1
      away.drawn += 1
    }
  }
  for (const row of rows.values()) {
    row.gd = row.gf - row.ga
    row.points = row.won * 3 + row.drawn
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.id - b.id)
}

export type BootRow = {
  playerId: number
  name: string
  team: string
  goals: number
  assists: number
  firstMinute: number
}

type BootTeam = { name: string; players: Array<{ id: number; name: string }> }
type BootEvent = { player_id: number; kind: string; minute: number | null; assist_player_id?: number | null }

export function goldenBoot(teams: BootTeam[], events: BootEvent[]): BootRow[] {
  const rows = new Map<number, BootRow>()
  for (const team of teams) {
    for (const player of team.players) {
      rows.set(player.id, {
        playerId: player.id,
        name: player.name,
        team: team.name,
        goals: 0,
        assists: 0,
        firstMinute: Number.MAX_SAFE_INTEGER,
      })
    }
  }
  for (const event of events) {
    const row = rows.get(event.player_id)
    if (!row) continue
    if (event.kind === "goal") {
      row.goals += 1
      if (event.minute != null) row.firstMinute = Math.min(row.firstMinute, event.minute)
      if (event.assist_player_id != null) {
        const helper = rows.get(event.assist_player_id)
        if (helper) helper.assists += 1
      }
    } else if (event.kind === "assist") row.assists += 1
  }
  return [...rows.values()]
    .filter((row) => row.goals > 0 || row.assists > 0)
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists || a.firstMinute - b.firstMinute || a.name.localeCompare(b.name))
}

export function goalDifference(value: number) {
  if (value > 0) return `+${value}`
  return String(value)
}
