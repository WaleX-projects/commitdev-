export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

// Generated via `supabase gen types typescript --local`
export interface Database {
  public: {
    Tables: Record<string, unknown>
    Views: Record<string, unknown>
    Functions: Record<string, unknown>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
