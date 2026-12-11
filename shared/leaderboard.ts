export type ScorerRow = {
  playerId: number
  name: string
  team: string
  goals: number
}

export type CardRow = {
  playerId: number
  name: string
  team: string
  yellow: number
  red: number
}

type TeamLike = {
  name: string
  players: Array<{ id: number; name: string }>
}

type EventLike = {
  player_id: number
  kind: string
}

export function leaderboards(teams: TeamLike[], events: EventLike[]) {
  const scorers = new Map<number, ScorerRow>()
  const cards = new Map<number, CardRow>()

  for (const team of teams) {
    for (const player of team.players) {
      scorers.set(player.id, {
        playerId: player.id,
        name: player.name,
        team: team.name,
        goals: 0,
      })
      cards.set(player.id, {
        playerId: player.id,
        name: player.name,
        team: team.name,
        yellow: 0,
        red: 0,
      })
    }
  }

  for (const event of events) {
    if (event.kind === "goal") {
      const row = scorers.get(event.player_id)
      if (row) row.goals += 1
    }
    if (event.kind === "yellow") {
      const row = cards.get(event.player_id)
      if (row) row.yellow += 1
    }
    if (event.kind === "red" || event.kind === "second_yellow") {
      const row = cards.get(event.player_id)
      if (row) row.red += 1
    }
  }

  return {
    scorers: [...scorers.values()]
      .filter((row) => row.goals > 0)
      .sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name)),
    cards: [...cards.values()]
      .filter((row) => row.yellow + row.red > 0)
      .sort(
        (a, b) => b.red - a.red || b.yellow - a.yellow || a.name.localeCompare(b.name),
      ),
  }
}

export function matchScore(
  match: { id: number; home_team_id: number; away_team_id: number },
  events: Array<{ match_id: number; team_id: number; kind: string }>,
) {
  let home = 0
  let away = 0
  for (const event of events) {
    if (event.match_id !== match.id || event.kind !== "goal") continue
    if (event.team_id === match.home_team_id) home += 1
    if (event.team_id === match.away_team_id) away += 1
  }
  return { home, away }
}
