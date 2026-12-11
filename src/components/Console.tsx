import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import { useTheme } from "../lib/theme"

export function Console({
  title,
  tournamentId,
  section,
  children,
}: {
  title: string
  tournamentId?: number
  section?: "matches" | "table" | "teams"
  children: ReactNode
}) {
  const { theme, toggle } = useTheme()
  const nextTheme = theme === "light" ? "dark" : "light"
  const page = tournamentId ? `${window.location.origin}/t/${tournamentId}` : window.location.origin
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${title} ${page}`)}`
  const settings = tournamentId ? `/t/${tournamentId}/settings` : "/account"
  return (
    <div className="console">
      <header className="console-head">
        <span className="console-mark" aria-hidden="true">
          <BallIcon />
        </span>
        <div className="console-titles">
          <h1>{title}</h1>
          <p>
            Referee & match console
            {" · "}
            <Link to={settings}>Settings</Link>
          </p>
        </div>
        <div className="console-tools">
          <a className="tool wa" href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label="Share on WhatsApp">
            <WhatsAppIcon />
          </a>
          <button
            type="button"
            className="tool theme"
            aria-label={`Switch to ${nextTheme} theme`}
            aria-pressed={theme === "dark"}
            onClick={toggle}
          >
            {theme === "light" ? <MoonIcon /> : <SunIcon />}
          </button>
        </div>
      </header>
      {children}
      {tournamentId ? <Dock tournamentId={tournamentId} section={section} /> : null}
    </div>
  )
}

function Dock({ tournamentId, section }: { tournamentId: number; section?: "matches" | "table" | "teams" }) {
  const base = `/t/${tournamentId}`
  const items = [
    { key: "matches" as const, to: base, label: "Matches & Ref", icon: <MatchesIcon /> },
    { key: "table" as const, to: `${base}/table`, label: "Table & Stats", icon: <TableIcon /> },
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

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        fill="#fff"
        d="M12 3.4A8.6 8.6 0 0 0 4.9 16.2L3.6 20.6l4.5-1.2A8.6 8.6 0 1 0 12 3.4zm4.7 12.2c-.2.6-1.1 1-1.6 1.1-.4.1-.9.2-2.9-.6-2.4-1-4-3.4-4.1-3.6-.1-.2-1-1.3-1-2.5s.6-1.8.9-2c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .5.4.2.5.7 1.7.7 1.8.1.2 0 .3-.1.5l-.3.4c-.1.1-.2.3-.1.5.2.3.7 1.2 1.6 1.9 1.1.9 2 1.1 2.3 1.3.2.1.4.1.5-.1l.5-.6c.1-.2.3-.2.5-.1l1.6.8c.2.1.4.2.4.3.1.2 0 .6-.2.9z"
      />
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
