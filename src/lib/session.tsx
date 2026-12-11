import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import type { Session } from "@supabase/supabase-js"
import { supabase } from "./supabase"

type SessionState = {
  ready: boolean
  session: Session | null
  email: string | null
  isAdmin: boolean
}

const SessionContext = createContext<SessionState>({
  ready: false,
  session: null,
  email: null,
  isAdmin: false,
})

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session)
      setReady(true)
    })
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      setReady(true)
    })
    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const role = session?.user.app_metadata?.role
  return (
    <SessionContext.Provider
      value={{
        ready,
        session,
        email: session?.user.email ?? null,
        isAdmin: role === "admin",
      }}
    >
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  return useContext(SessionContext)
}
