const url = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

function looksConfigured(value: string): boolean {
  if (!value) return false
  const lowered = value.toLowerCase()
  return !lowered.includes('your-project') && !lowered.includes('your-anon') && !lowered.includes('example.supabase')
}

export const supabaseUrl = url
export const supabaseAnonKey = anonKey

/** Demo Mode is the whole app until both Supabase values are present at build time. */
export const isSupabaseConfigured =
  url.startsWith('https://') && anonKey.length > 20 && looksConfigured(url) && looksConfigured(anonKey)

export const demoMode = !isSupabaseConfigured
