import { Github, Terminal } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth.tsx'

export function LoginPage() {
  const { session, loading, signInWithGitHub } = useAuth()

  if (!loading && session) {
    return <Navigate to="/" replace />
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#09090b] px-4">
      <div className="w-full max-w-sm space-y-6 rounded-2xl border border-zinc-800 bg-[#111114] p-8 text-center">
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
