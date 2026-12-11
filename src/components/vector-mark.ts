export type MarkKind = "team" | "player"

export type MarkMotif = "split" | "band" | "dot" | "dots" | "chevron" | "slash" | "ring" | "cross"

export type MarkShape = "shield" | "hex" | "pennant" | "diamond" | "circle" | "squircle" | "pill" | "blob"

export type MarkRecipe = {
  shape: MarkShape
  motif: MarkMotif
  fill: string
  ink: string
  accent: string
  path: string
}

const TEAM_SHAPES: MarkShape[] = ["shield", "hex", "pennant", "diamond", "circle", "squircle"]
const PLAYER_SHAPES: MarkShape[] = ["circle", "squircle", "pill", "hex", "blob", "diamond"]
const MOTIFS: MarkMotif[] = ["split", "band", "dot", "dots", "chevron", "slash", "ring", "cross"]

const PALETTE = [
  { fill: "#dff56a", ink: "#1a2508" },
  { fill: "#ff6b4a", ink: "#2a0d08" },
  { fill: "#f0c14a", ink: "#2a2108" },
  { fill: "#5ec8e8", ink: "#062028" },
  { fill: "#c4b5fd", ink: "#1c1430" },
  { fill: "#34d399", ink: "#04281c" },
  { fill: "#fb7185", ink: "#2a0c14" },
  { fill: "#60a5fa", ink: "#0b1a33" },
  { fill: "#f472b6", ink: "#2a1020" },
  { fill: "#fb923c", ink: "#2a1404" },
  { fill: "#a3e635", ink: "#1a2508" },
  { fill: "#2dd4bf", ink: "#042824" },
]

export const MARK_PATHS: Record<MarkShape, string> = {
  circle: "M16 3.2a12.8 12.8 0 1 0 0 25.6a12.8 12.8 0 1 0 0-25.6",
  squircle: "M10 3.2h12a6.8 6.8 0 0 1 6.8 6.8v12a6.8 6.8 0 0 1-6.8 6.8H10a6.8 6.8 0 0 1-6.8-6.8v-12A6.8 6.8 0 0 1 10 3.2z",
  hex: "M16 2.4 28.2 9.4v13.2L16 29.6 3.8 22.6V9.4z",
  shield: "M16 2.2 28 7.2v8.2c0 7.2-5.2 12-12 14.6C9.2 27.4 4 22.6 4 15.4V7.2z",
  diamond: "M16 2.2 29.8 16 16 29.8 2.2 16z",
  pennant: "M5 4.2h17.2L28 16l-5.8 11.8H5z",
  pill: "M12 3.2h8a8.8 8.8 0 0 1 8.8 8.8v8a8.8 8.8 0 0 1-8.8 8.8h-8A8.8 8.8 0 0 1 3.2 20v-8A8.8 8.8 0 0 1 12 3.2z",
  blob: "M16 2.4c6.4-.6 11.2 2.6 13 8.6 1.6 6.2-.6 12.2-6.6 15.2-6.4 3.2-13.8.6-17.2-5.6C2.2 14.6 6.2 5.2 12.4 3.2 13.6 2.8 14.8 2.6 16 2.4z",
}

function hash(input: string) {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mix(seed: number, salt: number) {
  let h = Math.imul(seed ^ Math.imul(salt, 0x9e3779b9), 0x85ebca6b)
  h ^= h >>> 13
  return h >>> 0
}

export function vectorSeed(kind: MarkKind, id: number | string | null | undefined, name: string) {
  return hash(`${kind}\0${id ?? ""}\0${name.trim().toLowerCase()}`)
}

export function vectorRecipe(kind: MarkKind, id: number | string | null | undefined, name: string): MarkRecipe {
  const seed = vectorSeed(kind, id, name)
  const shapes = kind === "team" ? TEAM_SHAPES : PLAYER_SHAPES
  const shape = shapes[mix(seed, 1) % shapes.length]
  const motif = MOTIFS[mix(seed, 2) % MOTIFS.length]
  const color = PALETTE[mix(seed, 3) % PALETTE.length]
  let accent = PALETTE[mix(seed, 4) % PALETTE.length]
  if (accent.fill === color.fill) accent = PALETTE[(mix(seed, 4) + 1) % PALETTE.length]
  return { shape, motif, fill: color.fill, ink: color.ink, accent: accent.fill, path: MARK_PATHS[shape] }
}
