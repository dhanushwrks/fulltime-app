import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import type { EmailOtpType, Session } from "@supabase/supabase-js"
import { useNavigate } from "react-router-dom"
import { supabase } from "./supabase"

type SessionState = {
  ready: boolean
  session: Session | null
  email: string | null
  isAdmin: boolean
  isGuest: boolean
  enterGuest: () => void
  leaveGuest: () => void
}

const GUEST_KEY = "fulltime-guest"

function storedGuest() {
  try {
    return localStorage.getItem(GUEST_KEY) === "1"
  } catch {
    return false
  }
}

const SessionContext = createContext<SessionState>({
  ready: false,
  session: null,
  email: null,
  isAdmin: false,
  isGuest: false,
  enterGuest: () => {},
  leaveGuest: () => {},
})

const OTP_TYPES = new Set<EmailOtpType>(["signup", "invite", "magiclink", "recovery", "email_change", "email"])
const handledLinks = new Set<string>()

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [guest, setGuest] = useState(storedGuest)
  const [ready, setReady] = useState(false)
  const navigate = useNavigate()

  function enterGuest() {
    try {
      localStorage.setItem(GUEST_KEY, "1")
    } catch {
      /* private browsing can block storage; the visit still stays view-only */
    }
    setGuest(true)
  }

  function leaveGuest() {
    try {
      localStorage.removeItem(GUEST_KEY)
    } catch {
      /* ignore */
    }
    setGuest(false)
  }

  useEffect(() => {
    let active = true
    const url = new URL(window.location.href)
    const described = url.searchParams.get("error_description")
    const tokenHash = url.searchParams.get("token_hash")
    const otpType = url.searchParams.get("type")
    const code = url.searchParams.get("code")
    const finish = (message?: string) => {
      if (message) {
        navigate(`/account?auth_error=${encodeURIComponent(message)}`, { replace: true })
        return
      }
      url.searchParams.delete("error")
      url.searchParams.delete("error_description")
      url.searchParams.delete("error_code")
      url.searchParams.delete("token_hash")
      url.searchParams.delete("type")
      url.searchParams.delete("code")
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`)
    }
    const recover = async () => {
      const link = described ?? tokenHash ?? code
      if (!link || handledLinks.has(link)) return
      handledLinks.add(link)
      if (described) {
        finish(described.replace(/\+/g, " "))
        return
      }
      if (tokenHash && otpType && OTP_TYPES.has(otpType as EmailOtpType)) {
        const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: otpType as EmailOtpType })
        finish(error?.message)
        return
      }
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code)
        finish(error?.message)
      }
    }
    void recover()
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (next) {
        try {
          localStorage.removeItem(GUEST_KEY)
        } catch {
          /* ignore */
        }
        setGuest(false)
      }
      setSession(next)
      setReady(true)
    })
    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [navigate])

  const role = session?.user.app_metadata?.role
  return (
    <SessionContext.Provider
      value={{
        ready,
        session,
        email: session?.user.email ?? null,
        isAdmin: role === "admin",
        isGuest: guest && !session,
        enterGuest,
        leaveGuest,
      }}
    >
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  return useContext(SessionContext)
}
