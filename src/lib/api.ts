import type { AppApi } from '../types'
import { demoMode, isSupabaseConfigured } from './config'
import { demoApi } from './demoApi'
import { supabaseApi } from './supabaseApi'

export const api: AppApi = isSupabaseConfigured ? supabaseApi : demoApi
export { demoMode }
