export type RosterRow = {
  team: string
  player: string
  shirt: number | null
  line: number
}

const HEADER = "team,player,shirt"

export function parseRosterCsv(text: string): { rows: RosterRow[] } | { error: string } {
  const source = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  const lines = source.split("\n")
  let headerIndex = -1
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index].trim() !== "") {
      headerIndex = index
      break
    }
  }
  if (headerIndex === -1) return { error: "The first row must be team,player,shirt" }

  const header = splitCsvLine(lines[headerIndex])
  if (!header) return { error: "The first row must be team,player,shirt" }
  const headerName = header.map((cell) => cell.trim().toLowerCase()).join(",")
  if (headerName !== HEADER) return { error: "The first row must be team,player,shirt" }

  const rows: RosterRow[] = []
  for (let index = headerIndex + 1; index < lines.length; index += 1) {
    const raw = lines[index]
    if (raw.trim() === "") continue
    const line = index + 1
    const cells = splitCsvLine(raw)
    if (!cells) return { error: `Row ${line} is not valid CSV` }
    if (cells.length !== 3) return { error: `Row ${line} must have team, player, and shirt` }
    const team = cells[0].trim().replace(/\s+/g, " ")
    const player = cells[1].trim().replace(/\s+/g, " ")
    const shirtText = cells[2].trim()
    if (!team || !player) return { error: `Row ${line} needs a team and a player` }
    if (team.length > 60) return { error: `Row ${line} team name is too long` }
    if (player.length > 60) return { error: `Row ${line} player name is too long` }
    let shirt: number | null = null
    if (shirtText !== "") {
      if (!/^\d{1,2}$/.test(shirtText)) return { error: `Row ${line}: shirt must be 1–99 or empty` }
      shirt = Number(shirtText)
      if (shirt < 1 || shirt > 99) return { error: `Row ${line}: shirt must be 1–99 or empty` }
    }
    rows.push({ team, player, shirt, line })
  }

  if (rows.length === 0) return { error: "The file has no players" }
  if (rows.length > 2000) return { error: "Import at most 2000 players at a time" }

  const seen = new Map<string, number>()
  for (const row of rows) {
    if (row.shirt == null) continue
    const key = `${row.team}\0${row.shirt}`
    const previous = seen.get(key)
    if (previous) {
      return { error: `${row.team} uses shirt ${row.shirt} on rows ${previous} and ${row.line}` }
    }
    seen.set(key, row.line)
  }

  return { rows }
}

/** Team names in one file, rejecting spellings that differ only by case. */
export function uniqueTeamNames(rows: RosterRow[]): { names: string[] } | { error: string } {
  const seen = new Map<string, string>()
  for (const row of rows) {
    const key = row.team.toLowerCase()
    const prior = seen.get(key)
    if (prior && prior !== row.team) return { error: `${prior} and ${row.team} are the same team` }
    seen.set(key, row.team)
  }
  return { names: [...seen.values()] }
}

function splitCsvLine(line: string) {
  const cells: string[] = []
  let current = ""
  let quoted = false
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        current += char
      }
      continue
    }
    if (char === '"') {
      quoted = true
      continue
    }
    if (char === ",") {
      cells.push(current)
      current = ""
      continue
    }
    current += char
  }
  if (quoted) return null
  cells.push(current)
  return cells
}
