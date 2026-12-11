import { CheckCircle2, Github, Terminal } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ErrorNotice } from '../components/Shared.tsx'
import { ApiClientError, api } from '../lib/api.ts'
import { useAuth } from '../lib/auth.tsx'
import { getErrorMessage } from '../lib/errors.ts'

export function DevicePage() {
  const { session, loading, authError, clearAuthError, signInWithGitHub } = useAuth()
  const [searchParams] = useSearchParams()
  const [code, setCode] = useState((searchParams.get('code') ?? '').toUpperCase())
  const [approved, setApproved] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleApprove(e: React.FormEvent) {
    e.preventDefault()
    if (!session?.refresh_token || !code.trim()) return
    setBusy(true)
    setErr(null)
    try {
      await api.approveDeviceCode(code.trim().toUpperCase(), session.refresh_token)
      setApproved(true)
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : getErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#09090b] px-4">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-zinc-800 bg-[#111114] p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Terminal className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">Authorize CLI</h1>
            <p className="text-xs text-zinc-400">
              Enter the 8-character code shown by{' '}
              <code className="text-emerald-300">cdv login</code>.
            </p>
          </div>
        </div>

        {approved ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>CLI authorized. You can close this tab and return to your terminal.</span>
          </div>
        ) : !loading && !session ? (
          <>
            {authError && <ErrorNotice message={authError} onDismiss={clearAuthError} />}
            <button
              type="button"
              onClick={() => void signInWithGitHub(window.location.href)}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              <Github className="h-4 w-4" />
              Sign in with GitHub to continue
            </button>
          </>
        ) : (
          <form onSubmit={(e) => void handleApprove(e)} className="space-y-4">
            {authError && <ErrorNotice message={authError} onDismiss={clearAuthError} />}
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/-/g, '').toUpperCase())}
              maxLength={9}
              required
              placeholder="ABCD1234"
              className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-4 py-3 text-center font-mono text-xl tracking-[0.25em] text-emerald-300 uppercase focus:border-emerald-500 focus:outline-none"
            />
            {err && <ErrorNotice message={err} onDismiss={() => setErr(null)} />}
            <button
              type="submit"
              disabled={busy || code.trim().length < 6}
              className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {busy ? 'Approving...' : 'Approve CLI Session'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
