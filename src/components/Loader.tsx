export function Loader({ label = "Loading", compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div className={compact ? "loader compact" : "loader"} role="status" aria-live="polite">
      <Spinner />
      <span>{label}</span>
    </div>
  )
}

export function Spinner() {
  return <span className="spinner" aria-hidden="true" />
}
