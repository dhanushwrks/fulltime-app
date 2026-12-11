import { useState, type FormEvent } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { Console } from "../components/Console"
import { Spinner } from "../components/Loader"
import { supabase } from "../lib/supabase"
import { useSession } from "../lib/session"
import { useTheme } from "../lib/theme"

export function AccountPage() {
  const { email, isAdmin, ready } = useSession()
  const { theme, toggle } = useTheme()
  const nextTheme = theme === "light" ? "dark" : "light"
  const [mode, setMode] = useState<"login" | "signup">("login")
  const [address, setAddress] = useState("")
  const [password, setPassword] = useState("")
  const [params] = useSearchParams()
  const [message, setMessage] = useState<string | null>(null)
  const linkError = params.get("auth_error")
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      if (mode === "signup") {
        const email = address.trim()
        const emailRedirectTo = `${window.location.origin}/`
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo },
        })
        if (signUpError) throw signUpError
        if (data.session) navigate("/")
        else setMessage("Account created. Open the confirmation link in the email. It brings you back here, signed in. You are a viewer, not an admin.")
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: address.trim(),
          password,
        })
        if (signInError) throw signInError
        navigate("/")
      }
      setPassword("")
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in")
    } finally {
      setBusy(false)
    }
  }

  if (!ready) {
    return (
      <Console title="Account" section="account" subtitle="Sign in">
        <p className="muted inset">Checking account…</p>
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
            ? "You can run the desk. Everyone else can still read fixtures without an account."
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
    <Console title="Account" section="account" subtitle={mode === "login" ? "Log in" : "Sign up"}>
    <section>
      <h1>{mode === "login" ? "Log in" : "Sign up"}</h1>
      <p className="muted">Viewers can sign up. New accounts are not admins. Scores stay public.</p>
      <div className="segment">
        <button type="button" aria-pressed={mode === "login"} onClick={() => setMode("login")}>
          Log in
        </button>
        <button type="button" aria-pressed={mode === "signup"} onClick={() => setMode("signup")}>
          Sign up
        </button>
      </div>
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
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={6}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {linkError ? <p className="error">{linkError}</p> : null}
        {error ? <p className="error">{error}</p> : null}
        {message ? <p className="ok">{message}</p> : null}
        <button className="whistle" type="submit" disabled={busy}>
          {busy ? <Spinner /> : null}
          {busy ? "Working" : mode === "login" ? "Log in" : "Create account"}
        </button>
      </form>
    </section>
    </Console>
  )
}
