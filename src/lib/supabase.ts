import { createClient } from "@supabase/supabase-js"

export const supabaseUrl = __SUPABASE_URL__
export const supabasePublishableKey = __SUPABASE_PUBLISHABLE_KEY__

// Implicit so a confirmation email opened in the mail app can sign the person in.
// The PKCE cookie from signup is not there when the link opens somewhere else.
export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    flowType: "implicit",
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  },
})
