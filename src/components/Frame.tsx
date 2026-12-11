import type { ReactNode } from "react"
import { Link, useLocation } from "react-router-dom"
import { useSession } from "../lib/session"
import { useTheme } from "../lib/theme"

export function Frame({ children }: { children: ReactNode }) {
  const { isAdmin } = useSession()
  const { theme, toggle } = useTheme()
  const { pathname } = useLocation()
  const nextTheme = theme === "light" ? "dark" : "light"
  const onSheet = pathname === "/" || pathname.startsWith("/t/") || pathname.startsWith("/m/")
  const onAccount = pathname.startsWith("/account")
  const onDesk = pathname.startsWith("/admin")
  return (
    <div className="phone">
      <header className="top">
        <Link to="/" className="mark">
          Fulltime
        </Link>
        <div className="top-actions">
          <p>Scores, live</p>
          <button
            type="button"
            className="theme"
            aria-pressed={theme === "light"}
            aria-label={`Switch to ${nextTheme} theme`}
            onClick={toggle}
          >
            {nextTheme === "light" ? "Light" : "Dark"}
          </button>
        </div>
      </header>
      <main>{children}</main>
      <nav className="tabs" aria-label="Main">
        <Link to="/" className={onSheet ? "active" : undefined} aria-current={onSheet ? "page" : undefined}>
          <FixturesIcon />
          <span>Fixtures</span>
        </Link>
        <Link to="/account" className={onAccount ? "active" : undefined} aria-current={onAccount ? "page" : undefined}>
          <AccountIcon />
          <span>Account</span>
        </Link>
        {isAdmin ? (
          <Link to="/admin" className={onDesk ? "active" : undefined} aria-current={onDesk ? "page" : undefined}>
            <DeskIcon />
            <span>Desk</span>
          </Link>
        ) : null}
      </nav>
    </div>
  )
}

function FixturesIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3.5 9.5h17M8 3.5v3M16 3.5v3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function AccountIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8.5" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M5.5 19.5c1.4-3 3.7-4.5 6.5-4.5s5.1 1.5 6.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function DeskIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="4.5" width="12" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M9 4.5h6v2.2H9zM9 11h6M9 15h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
