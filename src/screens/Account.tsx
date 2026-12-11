import { useState, type FormEvent } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { Console } from "../components/Console"
import { Spinner } from "../components/Loader"
import { supabase } from "../lib/supabase"
import { useSession } from "../lib/session"
import { useTheme } from "../lib/theme"

export function AccountPage() {
  const { email, isAdmin, isGuest, ready, enterGuest, leaveGuest } = useSession()
  const { theme, toggle } = useTheme()
  const nextTheme = theme === "light" ? "dark" : "light"
  const [address, setAddress] = useState("")
  const [password, setPassword] = useState("")
  const [params] = useSearchParams()
  const linkError = params.get("auth_error")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: address.trim(),
        password,
      })
      if (signInError) throw signInError
      leaveGuest()
      navigate("/")
      setPassword("")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in")
    } finally {
      setBusy(false)
    }
  }

  function continueAsGuest() {
    enterGuest()
    navigate("/")
  }

  if (!ready) {
    return (
      <Console title="Account" section="account" subtitle="Sign in">
        <p className="muted inset">Checking account…</p>
      </Console>
    )
  }

  if (isGuest && !email) {
    return (
      <Console title="Account" section="account" subtitle="Guest">
        <section>
          <h1>Guest</h1>
          <p className="muted">View only. You can follow fixtures and scores. The desk stays with admins.</p>
          <Link className="sheet-btn" to="/">
            Tournaments
          </Link>
          <button type="button" className="whistle" onClick={leaveGuest}>
            Log in instead
          </button>
        </section>
      </Console>
    )
  }

  if (email) {
    return (
      <Console title="Account" section="account" subtitle={isAdmin ? "Admin" : "Viewer"}>
      <section>
        <h1>{isAdmin ? "Admin" : "Viewer"}</h1>
        <p className="identity">{email}</p>
        <p className="muted">
          {isAdmin
            ? "You can run the desk. Guests can follow fixtures and scores."
            : "You can follow fixtures and scores. The desk stays with admins."}
        </p>
        <button type="button" className="secondary" aria-pressed={theme === "light"} onClick={toggle}>
          Switch to {nextTheme}
        </button>
        <Link className="sheet-btn" to="/">
          Tournaments
        </Link>
        {isAdmin ? (
          <Link className="sheet-btn" to="/admin">
            Desk
          </Link>
        ) : null}
        <button
          className="whistle"
          type="button"
          onClick={() => supabase.auth.signOut()}
        >
          Log out
        </button>
      </section>
      </Console>
    )
  }

  return (
    <Console title="Account" section="account" subtitle="Log in">
    <section>
      <h1>Log in</h1>
      <p className="muted">Admins sign in to run the desk. Guests can follow the fixtures without an account.</p>
      <form className="form" onSubmit={onSubmit}>
        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            required
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            minLength={6}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {linkError ? <p className="error">{linkError}</p> : null}
        {error ? <p className="error">{error}</p> : null}
        <button className="whistle" type="submit" disabled={busy}>
          {busy ? <Spinner /> : null}
          {busy ? "Working" : "Log in"}
        </button>
      </form>
      <button type="button" className="secondary" disabled={busy} onClick={continueAsGuest}>
        Continue as guest
      </button>
    </section>
    </Console>
  )
}
