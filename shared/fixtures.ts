export type FixtureStage = "pool_a" | "pool_b" | "semi" | "final" | "knockout"

export type FixtureSlot = {
  round: number
  home: number
  away: number
  stage: FixtureStage | null
}

export type PlannedMatch = {
  id: number
  status: string
  round: number
  stage?: string | null
  home: number
  away: number
  homeGoals: number
  awayGoals: number
}

/** Circle-method round robin. `legs` is how many times each pair meets. */
export function roundRobin(teamIds: number[], legs: number): FixtureSlot[] {
  const ids: Array<number | null> = [...teamIds]
  if (ids.length < 2 || legs < 1) return []
  if (ids.length % 2 === 1) ids.push(null)

  const count = ids.length
  const roundsPerLeg = count - 1
  const half = count / 2
  const fixtures: FixtureSlot[] = []
  let ring = [...ids]

  for (let leg = 0; leg < legs; leg += 1) {
    for (let round = 0; round < roundsPerLeg; round += 1) {
      for (let index = 0; index < half; index += 1) {
        let home = ring[index]
        let away = ring[count - 1 - index]
        if (leg % 2 === 1) {
          const swap = home
          home = away
          away = swap
        }
        if (home != null && away != null) {
          fixtures.push({
            round: leg * roundsPerLeg + round + 1,
            home,
            away,
            stage: null,
          })
        }
      }
      const fixed = ring[0]
      const rest = ring.slice(1)
      const moved = rest.pop()
      if (moved !== undefined) rest.unshift(moved)
      ring = [fixed, ...rest]
    }
  }

  return fixtures
}

/** Opening round of a single-elimination bracket. Team count must be a power of two. */
export function knockoutRound(teamIds: number[]): FixtureSlot[] {
  const fixtures: FixtureSlot[] = []
  for (let index = 0; index < teamIds.length; index += 2) {
    const home = teamIds[index]
    const away = teamIds[index + 1]
    if (home == null || away == null) continue
    fixtures.push({ round: 1, home, away, stage: "knockout" })
  }
  return fixtures
}

export function knockoutSize(count: number) {
  return count >= 2 && count <= 32 && (count & (count - 1)) === 0
}

export function poolSplit(teamIds: number[]) {
  if (teamIds.length < 4) return null
  const cut = Math.ceil(teamIds.length / 2)
  const poolA = teamIds.slice(0, cut)
  const poolB = teamIds.slice(cut)
  if (poolA.length < 2 || poolB.length < 2) return null
  return { poolA, poolB }
}

export function poolStage(teamIds: number[], legs: number): FixtureSlot[] {
  const pools = poolSplit(teamIds)
  if (!pools) return []
  const meetings = Math.max(1, legs)
  return [
    ...roundRobin(pools.poolA, meetings).map((slot) => ({ ...slot, stage: "pool_a" as const })),
    ...roundRobin(pools.poolB, meetings).map((slot) => ({ ...slot, stage: "pool_b" as const })),
  ]
}

export function openingFixtures(fixtureType: string, teamIds: number[], legs: number): { error?: string; slots: FixtureSlot[] } {
  if (fixtureType === "knockout") {
    if (!knockoutSize(teamIds.length)) return { error: "Knockout needs 2, 4, 8, 16, or 32 teams", slots: [] }
    return { slots: knockoutRound(teamIds) }
  }
  if (fixtureType === "pools") {
    if (!poolSplit(teamIds)) return { error: "Pools need at least 4 teams, split into Pool A and Pool B", slots: [] }
    return { slots: poolStage(teamIds, legs) }
  }
  if (teamIds.length < 2) return { error: "Add at least two teams", slots: [] }
  return { slots: roundRobin(teamIds, Math.max(1, legs)) }
}

export function rankTeams(
  teamIds: number[],
  matches: Array<{ status: string; home: number; away: number; homeGoals: number; awayGoals: number }>,
) {
  const rows = new Map<number, { id: number; points: number; gd: number; gf: number }>()
  for (const id of teamIds) rows.set(id, { id, points: 0, gd: 0, gf: 0 })
  for (const match of matches) {
    if (match.status !== "finished") continue
    const home = rows.get(match.home)
    const away = rows.get(match.away)
    if (!home || !away) continue
    home.gf += match.homeGoals
    away.gf += match.awayGoals
    home.gd += match.homeGoals - match.awayGoals
    away.gd += match.awayGoals - match.homeGoals
    if (match.homeGoals > match.awayGoals) home.points += 3
    else if (match.homeGoals < match.awayGoals) away.points += 3
    else {
      home.points += 1
      away.points += 1
    }
  }
  return [...rows.values()]
    .sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf || a.id - b.id)
    .map((row) => row.id)
}

function winnerOf(match: PlannedMatch) {
  if (match.status !== "finished" || match.homeGoals === match.awayGoals) return null
  return match.homeGoals > match.awayGoals ? match.home : match.away
}

function everyFinished(matches: PlannedMatch[]) {
  return matches.length > 0 && matches.every((match) => match.status === "finished")
}

export function nextStage(fixtureType: string, matches: PlannedMatch[]): { error?: string; slots?: FixtureSlot[]; done?: boolean } {
  if (fixtureType === "knockout") {
    const rows = matches.filter((match) => !match.stage || match.stage === "knockout")
    if (!rows.length) return { error: "Generate the first round first" }
    const round = Math.max(...rows.map((match) => match.round))
    const current = rows.filter((match) => match.round === round).sort((a, b) => a.id - b.id)
    if (current.length === 1 && current[0]?.status === "finished") return { done: true }
    if (current.some((match) => match.status !== "finished")) {
      return { error: "Finish this round before the next one. A level or abandoned match cannot send a team through." }
    }
    const winners = current.map(winnerOf)
    if (winners.some((team) => team == null)) {
      return { error: "A knockout match finished level. It needs a winner before the next round." }
    }
    const slots: FixtureSlot[] = []
    for (let index = 0; index < winners.length; index += 2) {
      const home = winners[index]
      const away = winners[index + 1]
      if (home == null || away == null) continue
      slots.push({ round: round + 1, home, away, stage: "knockout" })
    }
    if (!slots.length) return { error: "The next round needs an even number of winners" }
    return { slots }
  }

  if (fixtureType === "pools") {
    const pools = matches.filter((match) => match.stage === "pool_a" || match.stage === "pool_b")
    const semis = matches.filter((match) => match.stage === "semi").sort((a, b) => a.id - b.id)
    const finals = matches.filter((match) => match.stage === "final")
    if (!pools.length) return { error: "Generate the pool matches first" }
    if (!semis.length) {
      if (!everyFinished(pools)) {
        return { error: "Finish every pool match before the semis. An abandoned match does not move a team on." }
      }
      const placed = (stage: "pool_a" | "pool_b") => {
        const rows = pools.filter((match) => match.stage === stage)
        const ids = [...new Set(rows.flatMap((match) => [match.home, match.away]))]
        return rankTeams(ids, rows)
      }
      const poolA = placed("pool_a")
      const poolB = placed("pool_b")
      if (poolA.length < 2 || poolB.length < 2) return { error: "Each pool needs two teams" }
      return {
        slots: [
          { round: 1, stage: "semi", home: poolA[0], away: poolB[1] },
          { round: 1, stage: "semi", home: poolB[0], away: poolA[1] },
        ],
      }
    }
    if (!finals.length) {
      if (!everyFinished(semis)) return { error: "Finish both semis before the final" }
      const winners = semis.map(winnerOf)
      if (winners[0] == null || winners[1] == null) {
        return { error: "A semi-final finished level. It needs a winner before the final." }
      }
      return { slots: [{ round: 1, stage: "final", home: winners[0], away: winners[1] }] }
    }
    if (finals.every((match) => match.status === "finished")) return { done: true }
    return { error: "The final is already on the list" }
  }

  return { error: "These fixtures are already set" }
}

export function fixturePrompt(
  fixtureType: string | null | undefined,
  teamCount: number,
  matches: Array<{ status: string; stage?: string | null; round: number }>,
) {
  const type = fixtureType === "knockout" || fixtureType === "pools" ? fixtureType : "round_robin"
  if (type === "round_robin") {
    const started = matches.some((match) => match.status !== "scheduled")
    return {
      ready: teamCount >= 2 && !started,
      title: "Regenerate fixtures?",
      confirm: "Regenerate fixtures",
      body: started
        ? "The tournament has started, so the fixtures stay as they are."
        : `This replaces every scheduled match with a round robin for ${teamCount} teams.`,
    }
  }
  if (type === "knockout") {
    const rows = matches.filter((match) => !match.stage || match.stage === "knockout")
    if (!rows.length || rows.every((match) => match.status === "scheduled")) {
      const started = matches.some((match) => match.status !== "scheduled")
      return {
        ready: knockoutSize(teamCount) && !started,
        title: "Regenerate fixtures?",
        confirm: "Regenerate fixtures",
        body: started
          ? "The tournament has started, so the fixtures stay as they are."
          : knockoutSize(teamCount)
            ? "This replaces the scheduled matches and pairs the teams into the first round."
            : "Knockout needs 2, 4, 8, 16, or 32 teams.",
      }
    }
    const round = Math.max(...rows.map((match) => match.round))
    const current = rows.filter((match) => match.round === round)
    if (current.length === 1 && current[0]?.status === "finished") {
      return { ready: false, title: "Knockout complete", confirm: "Build next round", body: "The final is complete." }
    }
    if (current.length === 1) {
      return { ready: false, title: "Final", confirm: "Build next round", body: "The final is already on the list." }
    }
    if (current.every((match) => match.status === "finished")) {
      return {
        ready: true,
        title: "Build the next round?",
        confirm: "Build next round",
        body: "Winners are paired in the order those matches were played. A level score cannot go through.",
      }
    }
    return {
      ready: false,
      title: "Next round",
      confirm: "Build next round",
      body: "Finish this round before the next one. A level or abandoned match cannot send a team through.",
    }
  }
  const pools = matches.filter((match) => match.stage === "pool_a" || match.stage === "pool_b")
  const semis = matches.filter((match) => match.stage === "semi")
  const finals = matches.filter((match) => match.stage === "final")
  if (!pools.length || (pools.every((match) => match.status === "scheduled") && semis.length === 0)) {
    const started = matches.some((match) => match.status !== "scheduled")
    return {
      ready: teamCount >= 4 && !started,
      title: "Regenerate fixtures?",
      confirm: "Regenerate fixtures",
      body: started
        ? "The tournament has started, so the fixtures stay as they are."
        : teamCount >= 4
          ? "This replaces the scheduled matches. Teams split into Pool A and Pool B, and the top two from each pool reach the semis."
          : "Pools need at least 4 teams, split into Pool A and Pool B.",
    }
  }
  if (!semis.length) {
    const ready = pools.length > 0 && pools.every((match) => match.status === "finished")
    return {
      ready,
      title: "Build the semis?",
      confirm: "Build semis",
      body: ready
        ? "Pool A winner plays Pool B's runner-up. Pool B winner plays Pool A's runner-up."
        : "Finish every pool match first. The top two from each pool play the semis.",
    }
  }
  if (!finals.length) {
    const ready = semis.every((match) => match.status === "finished")
    return {
      ready,
      title: "Build the final?",
      confirm: "Build final",
      body: ready ? "The semi-final winners play the final." : "Finish both semis before the final.",
    }
  }
  return {
    ready: false,
    title: "Final",
    confirm: "Build final",
    body: finals.every((match) => match.status === "finished") ? "The final is complete." : "The final is already on the list.",
  }
}
