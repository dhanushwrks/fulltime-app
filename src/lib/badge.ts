const CLUB = new Set(["fc", "sc", "afc", "cf", "ac", "club", "the", "of", "and"])
const MASCOT = new Set([
  "strikers",
  "devils",
  "eagles",
  "united",
  "city",
  "town",
  "rovers",
  "athletic",
  "wanderers",
  "rangers",
  "albion",
  "hotspur",
  "boys",
  "girls",
  "ladies",
  "xi",
  "sports",
  "sporting",
])

const NAMED: Record<string, string> = {
  red: "RED",
  gold: "GLD",
  golden: "GLD",
  blue: "BLU",
  green: "GRN",
  white: "WHT",
  black: "BLK",
  navy: "NVY",
  pink: "PNK",
  orange: "ORG",
  silver: "SLV",
  purple: "PUR",
  yellow: "YLW",
}

const WORD_COLORS: Array<[RegExp, string]> = [
  [/\bred\b/i, "#e23b3b"],
  [/\bblues?\b/i, "#2f6fed"],
  [/\bnavy\b/i, "#1e3a8a"],
  [/\b(gold|golden)\b/i, "#e39b14"],
  [/\byellow\b/i, "#d4a017"],
  [/\bgreen\b/i, "#1f9d55"],
  [/\borange\b/i, "#ea580c"],
  [/\b(pink|rose)\b/i, "#db2777"],
  [/\b(purple|violet)\b/i, "#7c3aed"],
  [/\bblack\b/i, "#1f2937"],
  [/\bwhite\b/i, "#64748b"],
  [/\bsilver\b/i, "#64748b"],
]

const PALETTE = ["#e39b14", "#2f6fed", "#e23b3b", "#1f9d55", "#0f766e", "#7c3aed", "#db2777", "#ea580c", "#0891b2", "#b45309"]

function wordsOf(name: string) {
  return name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !/^\d+$/.test(word) && !CLUB.has(word.toLowerCase()))
}

function consonants(word: string) {
  return [...word].filter((char) => /[b-df-hj-np-tv-z]/i.test(char))
}

export function teamCode(name: string) {
  const words = wordsOf(name)
  if (!words.length) return "TM"
  const core = words.filter((word, index) => index === 0 || !MASCOT.has(word.toLowerCase()))
  const use = core.length ? core : words
  if (use.length >= 2) {
    const [first, second] = use
    const extra = consonants(second)
    const third = extra[1] ?? extra[0] ?? second[1] ?? first[1] ?? "X"
    return `${first[0]}${second[0]}${third}`.toUpperCase()
  }
  const word = use[0].replace(/[^A-Za-z]/g, "")
  if (!word) return "TM"
  const named = NAMED[word.toLowerCase()]
  if (named) return named
  const letters = consonants(word).join("")
  const raw = letters.length >= 3 ? letters : word
  return raw.slice(0, 3).toUpperCase().padEnd(3, word[0].toUpperCase())
}

export function teamColor(name: string) {
  for (const [pattern, color] of WORD_COLORS) {
    if (pattern.test(name)) return color
  }
  let hash = 0
  const key = name.trim().toLowerCase()
  for (let index = 0; index < key.length; index += 1) hash = (hash * 33 + key.charCodeAt(index)) >>> 0
  return PALETTE[hash % PALETTE.length]
}
