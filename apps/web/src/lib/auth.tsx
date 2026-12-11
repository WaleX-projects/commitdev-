import type { Platform } from '@commitdev/shared'
import type { Session, User } from '@supabase/supabase-js'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import { getErrorMessage } from './errors.ts'
import { supabase } from './supabase.ts'

export interface Profile {
  id: string
  github_login: string
  display_name: string | null
  avatar_url: string | null
  default_platforms: Platform[]
  auto_publish: boolean
}

interface AuthContextValue {
  session: Session | null
  user: User | null
  profile: Profile | null
  loading: boolean
  authError: string | null
  clearAuthError: () => void
  signInWithGitHub: (redirectTo?: string) => Promise<void>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState<string | null>(null)

  const loadProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, github_login, display_name, avatar_url, default_platforms, auto_publish')
      .eq('id', userId)
      .maybeSingle()
    if (error) throw error
    setProfile((data as Profile | null) ?? null)
  }, [])

  useEffect(() => {
    let mounted = true
    void supabase.auth
      .getSession()
      .then(async ({ data, error }) => {
        if (error) throw error
        if (!mounted) return
        setSession(data.session)
        if (data.session?.user) await loadProfile(data.session.user.id)
      })
      .catch((error: unknown) => {
        if (mounted) setAuthError(getErrorMessage(error, 'Could not restore your sign-in session.'))
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      if (nextSession?.user) {
        void loadProfile(nextSession.user.id).catch((error: unknown) => {
          setAuthError(getErrorMessage(error, 'Could not load your account profile.'))
        })
      } else {
        setProfile(null)
      }
    })

    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [loadProfile])

  const signInWithGitHub = useCallback(async (redirectTo?: string) => {
    setAuthError(null)
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'github',
        options: {
          redirectTo: redirectTo ?? window.location.origin,
        },
      })
      if (error) throw error
    } catch (error) {
      setAuthError(getErrorMessage(error, 'Could not start GitHub sign-in. Please try again.'))
    }
  }, [])

  const signOut = useCallback(async () => {
    setAuthError(null)
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      setSession(null)
      setProfile(null)
    } catch (error) {
      setAuthError(getErrorMessage(error, 'Could not sign out. Please try again.'))
    }
  }, [])

  const refreshProfile = useCallback(async () => {
    if (session?.user) {
      try {
        await loadProfile(session.user.id)
      } catch (error) {
        const message = getErrorMessage(error, 'Could not refresh your account profile.')
        setAuthError(message)
        throw new Error(message)
      }
    }
  }, [session, loadProfile])

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        loading,
        authError,
        clearAuthError: () => setAuthError(null),
        signInWithGitHub,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
