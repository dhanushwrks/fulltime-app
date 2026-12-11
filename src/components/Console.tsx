import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import { useTheme } from "../lib/theme"

export function Console({
  title,
  tournamentId,
  section,
  subtitle,
  children,
}: {
  title: string
  tournamentId?: number
  section?: "matches" | "table" | "teams" | "tournaments" | "account"
  subtitle?: string
  children: ReactNode
}) {
  const { theme, toggle } = useTheme()
  const nextTheme = theme === "light" ? "dark" : "light"
  const settings = tournamentId ? `/t/${tournamentId}/settings` : "/account"
  return (
    <div className="console">
      <header className="console-head">
        <span className="console-mark" aria-hidden="true">
          <BallIcon />
        </span>
        <div className="console-titles">
          <h1>{title}</h1>
          {tournamentId ? (
            <p>
              <Link to="/">Tournaments</Link>
              {subtitle ? <span>{subtitle}</span> : null}
            </p>
          ) : (
            <p>{subtitle ?? "Tournaments"}</p>
          )}
        </div>
        <div className="console-tools">
          <button
            type="button"
            className="tool theme"
            aria-label={`Switch to ${nextTheme} theme`}
            aria-pressed={theme === "dark"}
            onClick={toggle}
          >
            {theme === "light" ? <MoonIcon /> : <SunIcon />}
          </button>
          <Link className="tool gear" to={settings} aria-label="Settings">
            <GearIcon />
          </Link>
        </div>
      </header>
      {children}
      {tournamentId ? (
        <Dock tournamentId={tournamentId} section={section} />
      ) : (
        <HomeDock section={section === "account" ? "account" : "tournaments"} />
      )}
    </div>
  )
}

function HomeDock({ section }: { section: "tournaments" | "account" }) {
  const items = [
    { key: "tournaments" as const, to: "/", label: "Tournaments", icon: <MatchesIcon /> },
    { key: "account" as const, to: "/account", label: "Account", icon: <AccountIcon /> },
  ]
  return (
    <nav className="dock dock-two" aria-label="Fulltime">
      {items.map((item) => (
        <Link
          key={item.key}
          to={item.to}
          className={section === item.key ? "active" : undefined}
          aria-current={section === item.key ? "page" : undefined}
        >
          {item.icon}
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  )
}

function Dock({ tournamentId, section }: { tournamentId: number; section?: "matches" | "table" | "teams" | "tournaments" | "account" }) {
  const base = `/t/${tournamentId}`
  const items = [
    { key: "matches" as const, to: base, label: "Fixtures", icon: <MatchesIcon /> },
    { key: "table" as const, to: `${base}/table`, label: "Table", icon: <TableIcon /> },
    { key: "teams" as const, to: `${base}/teams`, label: "Teams", icon: <TeamsIcon /> },
  ]
  return (
    <nav className="dock" aria-label="Tournament">
      {items.map((item) => (
        <Link
          key={item.key}
          to={item.to}
          className={section === item.key ? "active" : undefined}
          aria-current={section === item.key ? "page" : undefined}
        >
          {item.icon}
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  )
}

function BallIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="12" cy="12" r="8.2" fill="none" stroke="#fff" strokeWidth="1.7" />
      <path d="M12 5.2 14.2 8.6h3.2L15.2 11 16.6 15H12l-1.6-4L8.6 8.6h3.2z" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        fill="#fff"
        d="M14.5 3.2a8.2 8.2 0 1 0 6.3 13.2A7 7 0 0 1 14.5 3.2z"
      />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        fill="#fff"
        fillRule="evenodd"
        d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.2 7.2 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.59.22-1.13.54-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.71 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.13.22.4.31.6.22l2.39-.96c.5.4 1.04.72 1.63.94l.36 2.54c.05.24.26.42.5.42h3.84c.24 0 .45-.18.5-.42l.36-2.54c.59-.22 1.13-.54 1.63-.94l2.39.96c.22.09.47 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"
      />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <circle cx="12" cy="12" r="3.4" fill="none" stroke="#fff" strokeWidth="1.8" />
      <path
        d="M12 3.2v2.2M12 18.6v2.2M3.2 12h2.2M18.6 12h2.2M5.8 5.8l1.6 1.6M16.6 16.6l1.6 1.6M18.2 5.8l-1.6 1.6M7.4 16.6l-1.6 1.6"
        fill="none"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  )
}

function AccountIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M5.5 19.2c1.2-2.6 3.4-3.8 6.5-3.8s5.3 1.2 6.5 3.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function MatchesIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 14.5c1.8 0 2.6-2.2 4.8-2.2 2.6 0 2.8 3.6 5.6 3.6 1.8 0 2.6-.9 3.8-1.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="18.2" cy="8.2" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M16.6 9.6 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function TableIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 19V11M10 19V6M15 19v-5M19 19H4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M17.2 3.2 18 4.8l1.7.2-1.3 1.2.4 1.7-1.6-.9-1.6.9.4-1.7-1.3-1.2 1.7-.2z" fill="currentColor" />
    </svg>
  )
}

export function TeamsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.2 4.6 7.4 6.4 10l1.4-.7V19h8.4V9.3l1.4.7 1.8-2.6L16 5.2l-2 1.5h-4z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  )
}
