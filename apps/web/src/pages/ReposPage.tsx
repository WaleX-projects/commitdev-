import { GitBranch, Loader2, Lock, Pause, Play, Plus, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Modal } from '../components/Modal.tsx'
import { EmptyState, ErrorNotice, PageHeader, SkeletonRows } from '../components/Shared.tsx'
import { ApiClientError, api, type GitHubRepoItem } from '../lib/api.ts'
import { useAuth } from '../lib/auth.tsx'
import { getErrorMessage } from '../lib/errors.ts'
import { supabase } from '../lib/supabase.ts'

interface RepoRow {
  id: string
  github_repo_id: number
  full_name: string
  default_branch: string
  is_private: boolean
  mode: 'tag' | 'auto'
  paused: boolean
}

interface RunNotice {
  message: string
  skipped: boolean
}

export function ReposPage() {
  const { user } = useAuth()
  const [repos, setRepos] = useState<RepoRow[]>([])
  const [available, setAvailable] = useState<GitHubRepoItem[]>([])
  const [loadingAvailable, setLoadingAvailable] = useState(false)
  const [loading, setLoading] = useState(true)
  const [draftRepo, setDraftRepo] = useState<RepoRow | null>(null)
  const [draftSha, setDraftSha] = useState('')
  const [triggering, setTriggering] = useState(false)
  const [msg, setMsg] = useState<RunNotice | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const loadRepos = useCallback(async () => {
    if (!user) {
      setLoading(false)
      return
    }
    try {
      const { data, error } = await supabase
        .from('repos')
        .select('id, github_repo_id, full_name, default_branch, is_private, mode, paused')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
      if (error) throw error
      setRepos((data ?? []) as RepoRow[])
      setErr(null)
    } catch (error) {
      setErr(getErrorMessage(error, 'Could not load repositories.'))
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void loadRepos()
  }, [loadRepos])

  async function handleDiscoverRepos() {
    setLoadingAvailable(true)
    setErr(null)
    try {
      const res = await api.listGitHubRepos()
      const linkedIds = new Set(repos.map((r) => r.github_repo_id))
      setAvailable(res.repos.filter((r) => !linkedIds.has(r.github_repo_id)))
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : getErrorMessage(e))
    } finally {
      setLoadingAvailable(false)
    }
  }

  async function handleLink(githubRepoId: number) {
    setErr(null)
    try {
      await api.linkRepo({ github_repo_id: githubRepoId })
      setAvailable((prev) => prev.filter((r) => r.github_repo_id !== githubRepoId))
      await loadRepos()
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : getErrorMessage(e))
    }
  }

  async function handleToggleMode(repo: RepoRow) {
    const nextMode = repo.mode === 'tag' ? 'auto' : 'tag'
    setErr(null)
    try {
      const { error } = await supabase.from('repos').update({ mode: nextMode }).eq('id', repo.id)
      if (error) throw error
      await loadRepos()
    } catch (error) {
      setErr(getErrorMessage(error, 'Could not update repository mode.'))
    }
  }

  async function handleTogglePaused(repo: RepoRow) {
    setErr(null)
    try {
      const { error } = await supabase
        .from('repos')
        .update({ paused: !repo.paused })
        .eq('id', repo.id)
      if (error) throw error
      await loadRepos()
    } catch (error) {
      setErr(getErrorMessage(error, 'Could not update repository status.'))
    }
  }

  async function handleTriggerRun(repo: RepoRow) {
    const shaTo = draftSha.trim()
    setErr(null)
    setMsg(null)
    setTriggering(true)
    try {
      const res = await api.triggerRun({
        repo_id: repo.id,
        sha_to: shaTo || undefined,
        branch: repo.default_branch,
      })
      setMsg(
        res.skipped
          ? {
              message:
                res.reason ??
                `A run for this commit already exists. No new run was started for ${repo.full_name}.`,
              skipped: true,
            }
          : {
              message: `Queued manual run ${res.run.id.slice(0, 8)} for ${repo.full_name}.`,
              skipped: false,
            },
      )
      setDraftRepo(null)
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : getErrorMessage(e))
    } finally {
      setTriggering(false)
    }
  }

  return (
    <div className="page-shell-wide space-y-6">
      <PageHeader
        title="Repositories"
        subtitle="Manage trigger modes or trigger a manual draft."
        actions={
          <button
            type="button"
            onClick={() => void handleDiscoverRepos()}
            disabled={loadingAvailable}
            className="flex h-11 items-center gap-2 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">
              {loadingAvailable ? 'Loading...' : 'Link GitHub Repo'}
            </span>
          </button>
        }
      />

      {err && !draftRepo && <ErrorNotice message={err} onDismiss={() => setErr(null)} />}
      {msg && (
        <div
          className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-4 py-3 text-sm ${
            msg.skipped
              ? 'border-[color-mix(in_srgb,var(--warning)_30%,transparent)] bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] text-[var(--warning)]'
              : 'border-[color-mix(in_srgb,var(--success)_30%,transparent)] bg-[color-mix(in_srgb,var(--success)_10%,transparent)] text-[var(--success)]'
          }`}
          role="status"
          aria-live="polite"
        >
          <span>{msg.message}</span>
          {msg.skipped && (
            <Link to="/" className="font-medium underline underline-offset-2">
              Open inbox
            </Link>
          )}
        </div>
      )}

      {available.length > 0 && (
        <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-[#111114] p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
            Available via GitHub App
          </h2>
          {available.map((r) => (
            <div
              key={r.github_repo_id}
              className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2"
            >
              <span className="font-mono text-xs text-zinc-200">{r.full_name}</span>
              <button
                type="button"
                onClick={() => void handleLink(r.github_repo_id)}
                className="rounded-md bg-emerald-500/20 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/30"
              >
                Link
              </button>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <SkeletonRows />
      ) : repos.length === 0 && !err ? (
        <EmptyState
          icon={<GitBranch className="h-5 w-5" />}
          title="No repositories linked"
          description="Link a GitHub repository to start generating drafts."
          action={
            <button
              type="button"
              onClick={() => void handleDiscoverRepos()}
              className="h-11 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)]"
            >
              Link GitHub Repo
            </button>
          }
        />
      ) : null}

      <div className="space-y-3">
        {repos.map((repo) => (
          <div
            key={repo.id}
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-[#111114] p-4"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <GitBranch className="h-4 w-4 text-emerald-400" />
                <span className="font-mono text-sm font-medium text-zinc-100">
                  {repo.full_name}
                </span>
                {repo.is_private && <Lock className="h-3.5 w-3.5 text-zinc-500" />}
              </div>
              <div className="text-xs text-zinc-500">
                default: <code className="text-zinc-300">{repo.default_branch}</code>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleToggleMode(repo)}
                className="rounded-lg border border-zinc-700 px-2.5 py-1.5 font-mono text-xs text-zinc-200 hover:border-emerald-500/40"
              >
                mode: <span className="text-emerald-300">{repo.mode}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleTogglePaused(repo)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs ${
                  repo.paused
                    ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    : 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                {repo.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {repo.paused ? 'Paused' : 'Active'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setErr(null)
                  setDraftRepo(repo)
                  setDraftSha('')
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/25"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Draft a post now
              </button>
            </div>
          </div>
        ))}
      </div>
      {draftRepo && (
        <Modal
          title="Draft a post now"
          description={`Start a manual run for ${draftRepo.full_name}. Leave the commit SHA blank to use the latest commit on ${draftRepo.default_branch}.`}
          onClose={() => setDraftRepo(null)}
          closeDisabled={triggering}
          footer={
            <>
              <button
                type="button"
                disabled={triggering}
                onClick={() => setDraftRepo(null)}
                className="h-11 rounded-lg border border-[var(--border)] px-4 text-sm hover:bg-[var(--surface)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={triggering}
                onClick={() => void handleTriggerRun(draftRepo)}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] hover:brightness-110"
              >
                {triggering && <Loader2 className="h-4 w-4 animate-spin" />}
                {triggering ? 'Starting…' : 'Start draft'}
              </button>
            </>
          }
        >
          <div className="space-y-4">
            {err && <ErrorNotice message={err} onDismiss={() => setErr(null)} />}
            <label className="block text-sm font-medium">
              Commit SHA
              <span className="ml-1 font-normal text-[var(--muted-foreground)]">optional</span>
              <input
                value={draftSha}
                onChange={(event) => setDraftSha(event.target.value)}
                aria-label="Commit SHA (optional)"
                placeholder="Use the latest commit"
                className="mt-2 h-12 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-mono text-sm placeholder:font-sans placeholder:text-[var(--dim)]"
              />
            </label>
          </div>
        </Modal>
      )}
    </div>
  )
}
