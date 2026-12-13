import type { Platform } from '@commitdev/shared'
import { CheckCircle2, ExternalLink, KeyRound, Loader2, Unplug } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Modal } from '../components/Modal.tsx'
import { PlatformBadge } from '../components/PlatformBadge.tsx'
import { ErrorNotice, PageHeader, SkeletonRows } from '../components/Shared.tsx'
import { ApiClientError, api } from '../lib/api.ts'
import { useAuth } from '../lib/auth.tsx'
import { getErrorMessage } from '../lib/errors.ts'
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
  const [blueskyHandle, setBlueskyHandle] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [disconnect, setDisconnect] = useState<Platform | null>(null)

  const loadIntegrations = useCallback(async () => {
    if (!user) {
      setLoading(false)
      return
    }
    try {
      const { data, error } = await supabase
        .from('integrations')
        .select('id, platform, account_label, status')
        .eq('user_id', user.id)
      if (error) throw error
      setRows((data ?? []) as IntegrationRow[])
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void loadIntegrations().catch((error: unknown) => {
      setErr(getErrorMessage(error, 'Could not load integrations.'))
    })
  }, [loadIntegrations])

  async function handleOAuthConnect(platform: 'linkedin' | 'x' | 'bluesky') {
    setBusy(platform)
    setErr(null)
    try {
      const handle = platform === 'bluesky' ? blueskyHandle.trim().replace(/^@/, '') : undefined
      const { url } = await api.startOAuth(platform, handle)
      window.location.href = url
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : getErrorMessage(e))
      setBusy(null)
    }
  }

  async function handleSaveKey(platform: 'devto' | 'hashnode') {
    const key = (apiKeys[platform] ?? '').trim()
    if (!key) {
      setErr('Enter an API key before saving.')
      return
    }
    setBusy(platform)
    setErr(null)
    try {
      await api.saveIntegrationKey(platform, key)
      setApiKeys((p) => ({ ...p, [platform]: '' }))
      await loadIntegrations()
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : getErrorMessage(e))
    } finally {
      setBusy(null)
    }
  }

  async function handleDisconnect(platform: Platform) {
    if (!user) return
    setBusy(platform)
    setErr(null)
    try {
      if (platform === 'bluesky') {
        await api.disconnectBluesky()
      } else {
        const { error } = await supabase
          .from('integrations')
          .delete()
          .eq('user_id', user.id)
          .eq('platform', platform)
        if (error) throw error
      }
      await loadIntegrations()
      setDisconnect(null)
    } catch (error) {
      setErr(getErrorMessage(error, `Could not disconnect ${platform}.`))
    } finally {
      setBusy(null)
    }
  }

  const byPlatform = new Map(rows.map((r) => [r.platform, r]))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Integrations"
        subtitle="Connect publishing targets. Credentials are encrypted with AES-256-GCM on the server."
      />

      {connectedParam && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
          <span>Connected {connectedParam} successfully.</span>
        </div>
      )}

      {err && !disconnect && (
        <ErrorNotice
          message={err}
          onDismiss={() => setErr(null)}
          onRetry={() =>
            void loadIntegrations().catch((error: unknown) =>
              setErr(getErrorMessage(error, 'Could not load integrations.')),
            )
          }
        />
      )}

      {loading ? <SkeletonRows count={4} /> : null}

      {!loading && (
        <div className="grid gap-4 md:grid-cols-2">
          {(['linkedin', 'x', 'bluesky'] as const).map((pl) => {
            const item = byPlatform.get(pl)
            return (
              <div
                key={pl}
                className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800 bg-[#111114] p-5"
              >
                <div className="flex items-center justify-between">
                  <PlatformBadge platform={pl} />
                  <span className="font-mono text-xs text-zinc-400">
                    {item
                      ? `${item.status} (${item.account_label ?? 'connected'})`
                      : 'not connected'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {pl === 'bluesky' && (
                    <input
                      type="text"
                      value={blueskyHandle}
                      onChange={(event) => setBlueskyHandle(event.target.value)}
                      placeholder="yourname.bsky.social"
                      aria-label="Bluesky handle"
                      className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500"
                    />
                  )}
                  <button
                    type="button"
                    disabled={busy === pl || (pl === 'bluesky' && !blueskyHandle.trim())}
                    onClick={() => void handleOAuthConnect(pl)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {item ? 'Reconnect' : 'Connect'}
                  </button>
                  {item && (
                    <button
                      type="button"
                      disabled={busy === pl}
                      onClick={() => {
                        setErr(null)
                        setDisconnect(pl)
                      }}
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
                    {item
                      ? `${item.status} (${item.account_label ?? 'connected'})`
                      : 'not connected'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={apiKeys[pl] ?? ''}
                    onChange={(e) => setApiKeys((p) => ({ ...p, [pl]: e.target.value }))}
                    placeholder={`Paste ${pl} API key...`}
                    aria-label={`${pl} API key`}
                    className="flex-1 rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500"
                  />
                  <button
                    type="button"
                    disabled={busy === pl || !(apiKeys[pl] ?? '').trim()}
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
                      onClick={() => {
                        setErr(null)
                        setDisconnect(pl)
                      }}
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
      )}
      {disconnect && (
        <Modal
          title={`Disconnect ${disconnect}?`}
          description="Future drafts will no longer publish to this platform. You can reconnect it at any time."
          onClose={() => setDisconnect(null)}
          closeDisabled={busy === disconnect}
          footer={
            <>
              <button
                type="button"
                disabled={busy === disconnect}
                onClick={() => setDisconnect(null)}
                className="h-11 rounded-lg border border-[var(--border)] px-4 text-sm hover:bg-[var(--surface)]"
              >
                Keep connected
              </button>
              <button
                type="button"
                disabled={busy === disconnect}
                onClick={() => void handleDisconnect(disconnect)}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[var(--destructive)] px-4 text-sm font-semibold text-zinc-950 hover:brightness-110"
              >
                {busy === disconnect && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy === disconnect ? 'Disconnecting…' : 'Disconnect'}
              </button>
            </>
          }
        >
          {err && <ErrorNotice message={err} onDismiss={() => setErr(null)} />}
        </Modal>
      )}
    </div>
  )
}
