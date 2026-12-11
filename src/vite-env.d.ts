/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __SUPABASE_URL__: string
declare const __SUPABASE_PUBLISHABLE_KEY__: string

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
}
