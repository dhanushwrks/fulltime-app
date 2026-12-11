import type { ReactNode } from "react"
import { NavLink } from "react-router-dom"
import { useSession } from "../lib/session"

export function Frame({ children }: { children: ReactNode }) {
  const { isAdmin } = useSession()
  return (
    <div className="phone">
      <header className="top">
        <NavLink to="/" className="mark">
          Fulltime
        </NavLink>
        <p>Scores, live</p>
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
