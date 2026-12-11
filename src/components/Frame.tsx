import type { ReactNode } from "react"
import { NavLink } from "react-router-dom"
import { useSession } from "../lib/session"
import { useTheme } from "../lib/theme"

export function Frame({ children }: { children: ReactNode }) {
  const { isAdmin } = useSession()
  const { theme, toggle } = useTheme()
  const nextTheme = theme === "light" ? "dark" : "light"
  return (
    <div className="phone">
      <header className="top">
        <NavLink to="/" className="mark">
          Fulltime
        </NavLink>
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
      <nav className="tabs">
        <NavLink to="/" end className={({ isActive }) => (isActive ? "active" : undefined)}>
          Fixtures
        </NavLink>
        <NavLink to="/account" className={({ isActive }) => (isActive ? "active" : undefined)}>
          Account
        </NavLink>
        {isAdmin ? (
          <NavLink to="/admin" className={({ isActive }) => (isActive ? "active" : undefined)}>
            Desk
          </NavLink>
        ) : null}
      </nav>
    </div>
  )
}
