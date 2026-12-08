import { PLATFORMS, type Platform } from '@commitdev/shared'
import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth.tsx'
import { supabase } from '../lib/supabase.ts'

export function SettingsPage() {
  const { user, profile, refreshProfile } = useAuth()
  const [defaultPlatforms, setDefaultPlatforms] = useState<Platform[]>(['linkedin'])
  const [autoPublish, setAutoPublish] = useState(false)
  const [styleSummary, setStyleSummary] = useState('')
  const [examples, setExamples] = useState<string[]>([])
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (profile) {
      setDefaultPlatforms(profile.default_platforms)
      setAutoPublish(profile.auto_publish)
    }
  }, [profile])

  useEffect(() => {
    if (!user) return
    void supabase
      .from('style_profile')
      .select('summary, examples')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setStyleSummary(String(data.summary ?? ''))
          setExamples(Array.isArray(data.examples) ? (data.examples as string[]) : [])
        }
      })
  }, [user])

  function togglePlatform(pl: Platform) {
    setDefaultPlatforms((prev) =>
      prev.includes(pl) ? (prev.length > 1 ? prev.filter((p) => p !== pl) : prev) : [...prev, pl],
    )
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!user) return
    setSaved(false)
    await Promise.all([
      supabase
        .from('profiles')
        .update({ default_platforms: defaultPlatforms, auto_publish: autoPublish })
        .eq('id', user.id),
      supabase.from('style_profile').update({ summary: styleSummary }).eq('user_id', user.id),
    ])
    await refreshProfile()
    setSaved(true)
  }

  return (
    <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-zinc-400">
          Defaults, auto-publish rules, and your learned writing style profile.
        </p>
      </div>

      <section className="space-y-4 rounded-xl border border-zinc-800 bg-[#111114] p-5">
        <div>
          <h2 className="text-sm font-medium text-zinc-100">Default Platforms</h2>
          <p className="text-xs text-zinc-400">
            Used when a <code className="text-emerald-300">[post]</code> commit does not specify a
            platform tag.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {PLATFORMS.map((pl) => {
              const active = defaultPlatforms.includes(pl)
              return (
                <button
                  key={pl}
                  type="button"
                  onClick={() => togglePlatform(pl)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize ${
                    active
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {pl}
                </button>
              )
            })}
          </div>
        </div>

        <label className="flex items-start gap-3 border-t border-zinc-800 pt-4">
          <input
            type="checkbox"
            checked={autoPublish}
            onChange={(e) => setAutoPublish(e.target.checked)}
            className="mt-1 accent-emerald-500"
          />
          <div>
            <div className="text-sm font-medium text-zinc-100">
              Auto-publish <code className="text-emerald-300">[post]</code> runs
            </div>
            <div className="text-xs text-zinc-400">
              Applies only to explicitly tagged pushes. Untagged suggestions in <code>auto</code>{' '}
              mode always require manual approval.
            </div>
          </div>
        </label>
      </section>

      <section className="space-y-3 rounded-xl border border-zinc-800 bg-[#111114] p-5">
        <div>
          <h2 className="text-sm font-medium text-zinc-100">Writing Style Profile</h2>
          <p className="text-xs text-zinc-400">
            Automatically refined from edits you make before approving drafts (max 120 words).
          </p>
        </div>
        <textarea
          rows={4}
          value={styleSummary}
          onChange={(e) => setStyleSummary(e.target.value)}
          placeholder="Describe your preferred voice, tone, formatting, and phrases to avoid..."
          className="w-full rounded-lg border border-zinc-800 bg-[#18181b] p-3 text-sm text-zinc-100"
        />
        {examples.length > 0 && (
          <div className="text-xs text-zinc-500">
            {examples.length} approved post example(s) stored for tone matching.
          </div>
        )}
      </section>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          Save Settings
        </button>
        {saved && (
          <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
            <Check className="h-4 w-4" />
            Saved
          </span>
        )}
      </div>
    </form>
  )
}
