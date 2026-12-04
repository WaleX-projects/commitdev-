import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getEnv } from './env.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ServiceSupabase = SupabaseClient<any>

let serviceClient: ServiceSupabase | null = null

export function getServiceSupabase(): ServiceSupabase {
  if (!serviceClient) {
    const env = getEnv()
    serviceClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    })
  }
  return serviceClient
}

export async function verifySupabaseBearer(token: string) {
  const db = getServiceSupabase()
  const { data, error } = await db.auth.getUser(token)
  if (error || !data.user) {
    return null
  }
  return data.user
}
