import { createClient } from "@supabase/supabase-js"

export const supabaseUrl = __SUPABASE_URL__
export const supabasePublishableKey = __SUPABASE_PUBLISHABLE_KEY__

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})
