import { createBrowserClient } from "@supabase/ssr"

export const supabaseUrl = __SUPABASE_URL__
export const supabasePublishableKey = __SUPABASE_PUBLISHABLE_KEY__

export const supabase = createBrowserClient(supabaseUrl, supabasePublishableKey)
