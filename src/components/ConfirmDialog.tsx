import { useEffect, useId } from "react"
import { Spinner } from "./Loader"

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busy,
  danger = true,
  onConfirm,
  onCancel,
}: {
  title: string
  body: string
  confirmLabel: string
  busy: boolean
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const titleId = useId()
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onCancel()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onCancel])

  return (
    <div className="dialog-back" role="presentation" onClick={() => { if (!busy) onCancel() }}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId}>{title}</h2>
        <p>{body}</p>
        <div className="dialog-actions">
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={danger ? "go-btn danger-fill" : "go-btn"} disabled={busy} onClick={onConfirm}>
            {busy ? <Spinner /> : null}
            {busy ? "Working" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
