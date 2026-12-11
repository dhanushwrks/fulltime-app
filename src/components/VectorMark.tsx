import { useId } from "react"
import { vectorRecipe, type MarkKind, type MarkMotif } from "./vector-mark"

export function VectorMark({
  kind,
  id,
  name,
  size = 32,
}: {
  kind: MarkKind
  id?: number | string | null
  name: string
  size?: number
}) {
  const recipe = vectorRecipe(kind, id, name)
  const clipId = `vm${useId().replace(/:/g, "")}`
  return (
    <svg className="vector" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clipId}>
          <path d={recipe.path} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <path d={recipe.path} fill={recipe.fill} />
        <Motif motif={recipe.motif} ink={recipe.ink} accent={recipe.accent} />
      </g>
      <path d={recipe.path} fill="none" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />
    </svg>
  )
}

function Motif({ motif, ink, accent }: { motif: MarkMotif; ink: string; accent: string }) {
  if (motif === "split") return <rect x="16" y="0" width="16" height="32" fill={accent} />
  if (motif === "band") return <rect x="0" y="13" width="32" height="6" fill={accent} />
  if (motif === "dot") return <circle cx="16" cy="16" r="5.5" fill={ink} />
  if (motif === "dots") {
    return (
      <>
        <circle cx="9" cy="16" r="2.4" fill={ink} />
        <circle cx="16" cy="16" r="2.4" fill={ink} />
        <circle cx="23" cy="16" r="2.4" fill={ink} />
      </>
    )
  }
  if (motif === "chevron") {
    return <path d="M8 13 L16 20 L24 13" fill="none" stroke={ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
  }
  if (motif === "slash") return <path d="M7 25 L25 7" fill="none" stroke={ink} strokeWidth="2.6" strokeLinecap="round" />
  if (motif === "ring") return <circle cx="16" cy="16" r="6.5" fill="none" stroke={ink} strokeWidth="2.4" />
  return <path d="M16 8 V24 M8 16 H24" fill="none" stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
}
