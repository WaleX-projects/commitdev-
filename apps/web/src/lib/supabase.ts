import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://srbmrjvxgjjzwzpqylen.supabase.co';
const supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNyYm1yanZ4Z2pqend6cHF5bGVuIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4NzU3MjE1MywiZXhwIjoyMTAzMTQ4MTUzfQ.1VdxaX49A-bq-nHmQ9cO2s-F-kbnUX2aWbrFo8ZkdZ0";
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
})
