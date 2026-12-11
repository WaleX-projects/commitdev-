import { Github, Terminal } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { ErrorNotice } from '../components/Shared.tsx'
import { useAuth } from '../lib/auth.tsx'

export function LoginPage() {
  const { session, loading, authError, clearAuthError, signInWithGitHub } = useAuth()

  if (!loading && session) {
    return <Navigate to="/" replace />
  }

  return (
    <div
      className="relative flex min-h-dvh items-center justify-center px-4"
      style={{
        backgroundImage: 'radial-gradient(circle at 1px 1px, var(--border) 1px, transparent 0)',
        backgroundSize: '24px 24px',
      }}
    >
      <div className="relative w-full max-w-sm space-y-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-center shadow-[0_8px_30px_rgba(0,0,0,.5)] sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
          <Terminal className="h-6 w-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-50">
            Commit<span className="text-emerald-400">Dev</span>
          </h1>
          <p className="text-sm text-zinc-400">
            Turn your Git pushes into developer posts automatically.
          </p>
        </div>

        {authError && <ErrorNotice message={authError} onDismiss={clearAuthError} />}

        <button
          type="button"
          onClick={() => void signInWithGitHub()}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
        >
          <Github className="h-4 w-4" />
          Continue with GitHub
        </button>
      </div>
    </div>
  )
}
