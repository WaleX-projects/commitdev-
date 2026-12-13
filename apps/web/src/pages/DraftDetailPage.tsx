import { ArrowLeft, Calendar, RefreshCw, Send, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PlatformBadge } from '../components/PlatformBadge.tsx'
import {
  CharacterCounter,
  ErrorNotice,
  ErrorState,
  SkeletonRows,
  StatusPill,
} from '../components/Shared.tsx'
import { ApiClientError, api, type DraftRecord } from '../lib/api.ts'
import { useAuth } from '../lib/auth.tsx'
import { getErrorMessage } from '../lib/errors.ts'
import { supabase } from '../lib/supabase.ts'

export default function DraftDetailPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const [draft, setDraft] = useState<DraftRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [title, setTitle] = useState('')
  const [saveState, setSaveState] = useState<'Saved' | 'Saving...' | 'Save error'>('Saved')
  const [mobileTab, setMobileTab] = useState<'Editor' | 'Preview'>('Editor')
  const [showDiff, setShowDiff] = useState(false)
  const [events, setEvents] = useState<Array<{ id: number; kind: string; message: string }>>([])
  const [questions, setQuestions] = useState<
    Array<{ id: string; question: string; answer: string | null; status: string }>
  >([])
  const [run, setRun] = useState<{
    sha_to: string
    commit_messages: unknown[]
    repos: { full_name: string } | null
  } | null>(null)
  const [media, setMedia] = useState<Array<{ id: string; storage_path: string; type: string }>>([])
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [scheduled, setScheduled] = useState('')
  const [redoNote, setRedoNote] = useState('')
  const saveTimer = useRef<number | null>(null)

  const loadDraft = useCallback(async () => {
    if (!id || !user) {
      setLoading(false)
      return
    }
    setError(null)
    try {
      const { data, error: queryError } = await supabase
        .from('drafts')
        .select('*')
        .eq('id', id)
        .eq('user_id', user.id)
        .maybeSingle()
      if (queryError) throw queryError
      if (!data) {
        setDraft(null)
        return
      }
      const record = data as unknown as DraftRecord
      setDraft(record)
      setContent(record.final_content)
      setTitle(record.title ?? '')
      setScheduled(record.scheduled_at ? record.scheduled_at.slice(0, 16) : '')
      const [runRes, eventRes, questionRes, mediaRes] = await Promise.all([
        supabase
          .from('agent_runs')
          .select('sha_to, commit_messages, repos(full_name)')
          .eq('id', record.run_id)
          .maybeSingle(),
        supabase
          .from('agent_run_events')
          .select('id, kind, message')
          .eq('run_id', record.run_id)
          .order('id', { ascending: false })
          .limit(20),
        supabase
          .from('agent_questions')
          .select('id, question, answer, status')
          .eq('run_id', record.run_id),
        supabase.from('media').select('id, storage_path, type').eq('draft_id', record.id),
      ])
      const relatedError = runRes.error ?? eventRes.error ?? questionRes.error ?? mediaRes.error
      if (relatedError) throw relatedError
      setRun((runRes.data as unknown as typeof run) ?? null)
      setEvents((eventRes.data as unknown as typeof events) ?? [])
      setQuestions((questionRes.data as unknown as typeof questions) ?? [])
      setMedia((mediaRes.data as unknown as typeof media) ?? [])
    } catch (error) {
      setError(getErrorMessage(error, 'Could not load this draft.'))
    } finally {
      setLoading(false)
    }
  }, [id, user])

  useEffect(() => {
    void loadDraft()
    if (!id) return
    const channel = supabase
      .channel(`draft-${id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'drafts', filter: `id=eq.${id}` },
        () => void loadDraft(),
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [id, loadDraft])

  useEffect(() => {
    if (draft?.status !== 'draft') return
    if (content === draft.final_content && title === (draft.title ?? '')) return
    setSaveState('Saving...')
    if (saveTimer.current) window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(async () => {
      try {
        const { error: saveError } = await supabase
          .from('drafts')
          .update({ final_content: content, title: title || null })
          .eq('id', draft.id)
        if (saveError) throw saveError
        setActionError(null)
        setSaveState('Saved')
      } catch (error) {
        setActionError(getErrorMessage(error, 'Could not save your edits.'))
        setSaveState('Save error')
      }
    }, 800)
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
    }
  }, [content, title, draft])

  async function approve() {
    if (!draft) return
    setBusy(true)
    setActionError(null)
    try {
      if (content !== draft.final_content || title !== (draft.title ?? '')) {
        const { error: editError } = await supabase
          .from('drafts')
          .update({ final_content: content, title: title || null })
          .eq('id', draft.id)
        if (editError) throw editError
      }
      if (scheduled) {
        const scheduleDate = new Date(scheduled)
        if (Number.isNaN(scheduleDate.getTime())) throw new Error('Choose a valid schedule time.')
        const { error } = await supabase
          .from('drafts')
          .update({ scheduled_at: scheduleDate.toISOString() })
          .eq('id', draft.id)
        if (error) throw error
      }
      setSaveState('Saved')
      await api.approveDraft(draft.id)
      await loadDraft()
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function regenerate() {
    if (!draft) return
    setBusy(true)
    setActionError(null)
    try {
      await api.regenerateDraft(draft.id, redoNote)
      await loadDraft()
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function reject() {
    if (!draft) return
    setBusy(true)
    setActionError(null)
    try {
      const { error: rejectError } = await supabase
        .from('drafts')
        .update({ status: 'rejected' })
        .eq('id', draft.id)
      if (rejectError) throw rejectError
      await loadDraft()
    } catch (error) {
      setActionError(getErrorMessage(error, 'Could not reject this draft.'))
    } finally {
      setBusy(false)
    }
  }

  if (loading)
    return (
      <div className="page-shell">
        <SkeletonRows count={5} />
      </div>
    )
  if (error) return <ErrorState message={error} retry={() => void loadDraft()} />
  if (!draft)
    return (
      <div className="app-card p-10 text-center">
        <h1 className="text-xl font-semibold">Draft not found</h1>
        <Link to="/" className="mt-4 inline-block text-sm text-[var(--accent)]">
          Back to Inbox
        </Link>
      </div>
    )

  const limit =
    draft.platform === 'x'
      ? 280
      : draft.platform === 'bluesky'
        ? 300
        : draft.platform === 'linkedin'
          ? 3000
          : 100000
  const isDraft = draft.status === 'draft'
  const tone =
    draft.status === 'published'
      ? 'success'
      : draft.status === 'failed'
        ? 'danger'
        : draft.status === 'publishing'
          ? 'info'
          : 'neutral'

  return (
    <div className="page-shell-wide pb-24">
      <Link
        to="/"
        className="mb-4 inline-flex h-11 items-center gap-2 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Inbox
      </Link>
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <PlatformBadge platform={draft.platform} />
            <StatusPill status={draft.status} tone={tone} />
          </div>
          <h1 className="mt-3 text-2xl font-semibold tracking-[-0.01em]">
            {draft.title || 'Draft'}
          </h1>
          <p className="mt-1 font-mono text-xs text-[var(--mint)]">
            {run?.repos?.full_name ?? 'Repository'} ·{' '}
            {run?.sha_to?.slice(0, 7) ?? draft.run_id.slice(0, 7)}
          </p>
        </div>
        <span className="tabular text-xs text-[var(--muted-foreground)]">
          {new Date(draft.created_at).toLocaleString()}
        </span>
      </header>

      {actionError && (
        <div className="mb-4">
          <ErrorNotice message={actionError} onDismiss={() => setActionError(null)} />
        </div>
      )}
      {draft.error && (
        <div className="mb-4 rounded-xl border border-[color-mix(in_srgb,var(--destructive)_30%,transparent)] bg-[color-mix(in_srgb,var(--destructive)_10%,transparent)] p-3 text-sm text-[var(--destructive)]">
          {draft.error}
        </div>
      )}

      <div
        className="mb-4 flex rounded-lg border border-[var(--border)] p-1 lg:hidden"
        role="tablist"
      >
        {(['Editor', 'Preview'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={mobileTab === tab}
            onClick={() => setMobileTab(tab)}
            className={`h-11 flex-1 rounded-md text-sm ${mobileTab === tab ? 'bg-[var(--surface-raised)]' : 'text-[var(--muted-foreground)]'}`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <section
          className={`app-card p-4 sm:p-5 ${mobileTab === 'Preview' ? 'hidden lg:block' : 'block'}`}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs text-[var(--muted-foreground)]">{saveState}</span>
            <button
              type="button"
              onClick={() => setShowDiff((v) => !v)}
              className="h-11 rounded-lg border border-[var(--border)] px-3 text-xs"
            >
              {showDiff ? 'Hide diff' : 'Original vs edited'}
            </button>
          </div>
          {(draft.platform === 'devto' || draft.platform === 'hashnode') && (
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={!isDraft}
              placeholder="Article title"
              className="mb-3 min-h-11 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3"
            />
          )}
          {showDiff ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <pre className="whitespace-pre-wrap rounded-lg border border-[var(--border)] p-3 text-xs">
                {draft.original_content}
              </pre>
              <pre className="whitespace-pre-wrap rounded-lg border border-[var(--accent)]/30 p-3 text-xs">
                {content}
              </pre>
            </div>
          ) : (
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              disabled={!isDraft}
              className="min-h-72 w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-3 text-sm leading-6"
            />
          )}
          <div className="mt-2 flex justify-end">
            <CharacterCounter value={content} limit={limit} xThread={draft.platform === 'x'} />
          </div>
        </section>
        <aside
          className={`lg:sticky lg:top-6 lg:h-fit ${mobileTab === 'Editor' ? 'hidden lg:block' : 'block'}`}
        >
          <div className="app-card p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-semibold">Preview</h2>
            <article className="rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] p-4">
              <div className="text-xs text-[var(--muted-foreground)]">
                {draft.platform === 'devto' || draft.platform === 'hashnode'
                  ? title
                  : 'Post preview'}
              </div>
              {draft.platform === 'x' || draft.platform === 'bluesky' ? (
                content
                  .split(/\n---\n/)
                  .filter(Boolean)
                  .map((post) => (
                    <p key={post} className="mt-3 whitespace-pre-wrap text-sm leading-6">
                      {post}
                    </p>
                  ))
              ) : (
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{content}</p>
              )}
            </article>
          </div>
        </aside>
      </div>

      <section className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="app-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold">Context</h2>
          <div className="mt-3 space-y-3">
            {run?.commit_messages && (run.commit_messages as unknown[]).length > 0 ? (
              (run.commit_messages as string[]).map((message) => (
                <p
                  key={message}
                  className="rounded-lg border border-[var(--border)] px-3 py-2 font-mono text-xs"
                >
                  {message}
                </p>
              ))
            ) : (
              <p className="text-sm text-[var(--muted-foreground)]">No commit context available.</p>
            )}
          </div>
        </div>
        <div className="app-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold">Questions & answers</h2>
          <div className="mt-3 space-y-3">
            {questions.map((q) => (
              <div key={q.id} className="border-b border-[var(--border)] pb-3 last:border-0">
                <p className="text-sm">{q.question}</p>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  {q.answer ?? q.status}
                </p>
              </div>
            ))}
            {questions.length === 0 && (
              <p className="text-sm text-[var(--muted-foreground)]">No questions for this draft.</p>
            )}
          </div>
        </div>
      </section>
      <section className="app-card mt-4 p-4 sm:p-5">
        <h2 className="text-sm font-semibold">Run timeline</h2>
        <div className="mt-3 space-y-2">
          {events.map((event) => (
            <div key={event.id} className="flex gap-3 text-sm">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
              <span className="text-[var(--muted-foreground)]">{event.message}</span>
            </div>
          ))}
          {events.length === 0 && (
            <p className="text-sm text-[var(--muted-foreground)]">No run events available.</p>
          )}
        </div>
      </section>
      {draft.status === 'published' && draft.scheduled_at && (
        <div className="mt-4 rounded-xl border border-[var(--success)]/30 bg-[var(--success)]/10 p-4 text-sm text-[var(--success)]">
          Published post available.
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--surface)] px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 md:static md:mt-4 md:rounded-xl md:border md:p-4">
        {draft.status === 'published' && (
          <p className="mb-3 text-sm text-[var(--success)]">Published</p>
        )}
        <div className="grid gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <button
            type="button"
            disabled={!isDraft || busy}
            onClick={() => void approve()}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)] sm:w-auto"
          >
            <Send className="h-4 w-4" />
            Approve &amp; Publish
          </button>
          <label className="flex h-12 items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 text-xs sm:justify-center">
            <Calendar className="h-4 w-4" />
            <span className="sr-only sm:not-sr-only">Schedule</span>
            <input
              type="datetime-local"
              value={scheduled}
              onChange={(e) => setScheduled(e.target.value)}
              disabled={!isDraft}
              className="max-w-36 text-xs"
            />
          </label>
          <input
            value={redoNote}
            onChange={(e) => setRedoNote(e.target.value)}
            disabled={!isDraft}
            placeholder="Redo note"
            className="h-12 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 text-sm sm:w-36"
          />
          <button
            type="button"
            disabled={!isDraft || busy}
            onClick={() => void regenerate()}
            className="flex h-12 items-center justify-center gap-2 rounded-lg border border-[var(--border)] px-3 text-sm"
          >
            <RefreshCw className="h-4 w-4" />
            Regenerate
          </button>
          <button
            type="button"
            disabled={!isDraft || busy}
            onClick={() => void reject()}
            className="flex h-12 items-center justify-center gap-2 rounded-lg border border-[color-mix(in_srgb,var(--destructive)_30%,transparent)] px-3 text-sm text-[var(--destructive)]"
          >
            <Trash2 className="h-4 w-4" />
            Reject
          </button>
        </div>
      </div>
    </div>
  )
}
