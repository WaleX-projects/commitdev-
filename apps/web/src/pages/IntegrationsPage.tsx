import type { Platform } from '@commitdev/shared'
import { CheckCircle2, ExternalLink, KeyRound, Unplug } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PlatformBadge } from '../components/PlatformBadge.tsx'
import { ApiClientError, api } from '../lib/api.ts'
import { useAuth } from '../lib/auth.tsx'
import { supabase } from '../lib/supabase.ts'

interface IntegrationRow {
  id: string
  platform: Platform
  account_label: string | null
  status: 'active' | 'expired' | 'revoked'
}

export function IntegrationsPage() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const connectedParam = searchParams.get('connected')
  const [rows, setRows] = useState<IntegrationRow[]>([])
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({})
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const loadIntegrations = useCallback(async () => {
    if (!user) return
    const { data } = await supabase
      .from('integrations')
      .select('id, platform, account_label, status')
      .eq('user_id', user.id)
    setRows((data ?? []) as IntegrationRow[])
  }, [user])

  useEffect(() => {
    void loadIntegrations()
  }, [loadIntegrations])

  async function handleOAuthConnect(platform: 'linkedin' | 'x') {
    setBusy(platform)
    setErr(null)
    try {
      const { url } = await api.startOAuth(platform)
      window.location.href = url
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : String(e))
      setBusy(null)
    }
  }

  async function handleSaveKey(platform: 'devto' | 'hashnode') {
    const key = (apiKeys[platform] ?? '').trim()
    if (!key) return
    setBusy(platform)
    setErr(null)
    try {
      await api.saveIntegrationKey(platform, key)
      setApiKeys((p) => ({ ...p, [platform]: '' }))
      await loadIntegrations()
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  async function handleDisconnect(platform: Platform) {
    if (!user) return
    setBusy(platform)
    await supabase.from('integrations').delete().eq('user_id', user.id).eq('platform', platform)
    await loadIntegrations()
    setBusy(null)
  }

  const byPlatform = new Map(rows.map((r) => [r.platform, r]))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Integrations</h1>
        <p className="text-sm text-zinc-400">
          Connect publishing targets. Credentials are encrypted with AES-256-GCM on the server.
        </p>
      </div>

      {connectedParam && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
          <span>Connected {connectedParam} successfully.</span>
        </div>
      )}

      {err && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
          {err}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {(['linkedin', 'x'] as const).map((pl) => {
          const item = byPlatform.get(pl)
          return (
            <div
              key={pl}
              className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800 bg-[#111114] p-5"
            >
              <div className="flex items-center justify-between">
                <PlatformBadge platform={pl} />
                <span className="font-mono text-xs text-zinc-400">
                  {item ? `${item.status} (${item.account_label ?? 'connected'})` : 'not connected'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy === pl}
                  onClick={() => void handleOAuthConnect(pl)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  {item ? 'Reconnect OAuth' : 'Connect OAuth'}
                </button>
                {item && (
                  <button
                    type="button"
                    disabled={busy === pl}
                    onClick={() => void handleDisconnect(pl)}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:text-red-300"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                )}
              </div>
            </div>
          )
        })}

        {(['devto', 'hashnode'] as const).map((pl) => {
          const item = byPlatform.get(pl)
          return (
            <div
              key={pl}
              className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800 bg-[#111114] p-5"
            >
              <div className="flex items-center justify-between">
                <PlatformBadge platform={pl} />
                <span className="font-mono text-xs text-zinc-400">
                  {item ? `${item.status} (${item.account_label ?? 'connected'})` : 'not connected'}
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  value={apiKeys[pl] ?? ''}
                  onChange={(e) => setApiKeys((p) => ({ ...p, [pl]: e.target.value }))}
                  placeholder={`Paste ${pl} API key...`}
                  className="flex-1 rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500"
                />
                <button
                  type="button"
                  disabled={busy === pl}
                  onClick={() => void handleSaveKey(pl)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Save
                </button>
                {item && (
                  <button
                    type="button"
                    disabled={busy === pl}
                    onClick={() => void handleDisconnect(pl)}
                    className="rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-red-300"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
