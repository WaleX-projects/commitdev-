import { PLATFORMS, type Platform } from '@commitdev/shared'
import {
  AlertTriangle,
  Calendar,
  Check,
  ImagePlus,
  Loader2,
  MessageSquare,
  PenLine,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { PlatformBadge } from '../components/PlatformBadge.tsx'
import {
  CharacterCounter,
  EmptyState,
  ErrorState,
  PageHeader,
  SkeletonRows,
} from '../components/Shared.tsx'
import { ApiClientError, api, type DraftRecord } from '../lib/api.ts'
import { useAuth } from '../lib/auth.tsx'
import { supabase } from '../lib/supabase.ts'

interface RunRow {
  id: string
  status: string
  sha_to: string
  trigger: string
  repos: { full_name: string } | null
}

interface EventRow {
  id: number
  run_id: string
  kind: 'status' | 'tool' | 'note'
  message: string
}

interface QuestionRow {
  id: string
  run_id: string
  question: string
  options: string[] | null
  allow_free_text: boolean
}

interface MediaRow {
  id: string
  draft_id: string
  storage_path: string
  type: string
}

export function InboxPage() {
  const { user } = useAuth()
  const [runs, setRuns] = useState<RunRow[]>([])
  const [events, setEvents] = useState<EventRow[]>([])
  const [questions, setQuestions] = useState<QuestionRow[]>([])
  const [drafts, setDrafts] = useState<DraftRecord[]>([])
  const [media, setMedia] = useState<MediaRow[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [edits, setEdits] = useState<Record<string, { title: string; content: string }>>({})
  const [redoNotes, setRedoNotes] = useState<Record<string, string>>({})
  const [scheduleInputs, setScheduleInputs] = useState<Record<string, string>>({})

  const [composeOpen, setComposeOpen] = useState(false)
  const [composePlatform, setComposePlatform] = useState<Platform>('linkedin')
  const [composeTitle, setComposeTitle] = useState('')
  const [composeText, setComposeText] = useState('')
  const [composePolish, setComposePolish] = useState(false)

  const loadInbox = useCallback(async () => {
    if (!user) return
    const [runsRes, qRes, dRes] = await Promise.all([
      supabase
        .from('agent_runs')
        .select('id, status, sha_to, trigger, repos(full_name)')
        .eq('user_id', user.id)
        .in('status', ['queued', 'investigating', 'waiting_for_user', 'drafting'])
        .order('created_at', { ascending: false }),
      supabase
        .from('agent_questions')
        .select('id, run_id, question, options, allow_free_text')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .order('created_at', { ascending: true }),
      supabase
        .from('drafts')
        .select('*')
        .eq('user_id', user.id)
        .in('status', ['draft', 'failed'])
        .order('created_at', { ascending: true }),
    ])

    const nextRuns = (runsRes.data ?? []) as unknown as RunRow[]
    const nextDrafts = (dRes.data ?? []) as DraftRecord[]
    setRuns(nextRuns)
    setQuestions((qRes.data ?? []) as QuestionRow[])
    setDrafts(nextDrafts)

    const runIds = [...new Set([...nextRuns.map((r) => r.id), ...nextDrafts.map((d) => d.run_id)])]
    const draftIds = nextDrafts.map((d) => d.id)

    const [evRes, mediaRes] = await Promise.all([
      runIds.length
        ? supabase
            .from('agent_run_events')
            .select('id, run_id, kind, message')
            .in('run_id', runIds)
            .order('id', { ascending: false })
        : Promise.resolve({ data: [] }),
      draftIds.length
        ? supabase.from('media').select('id, draft_id, storage_path, type').in('draft_id', draftIds)
        : Promise.resolve({ data: [] }),
    ])

    setEvents((evRes.data ?? []) as EventRow[])
    setMedia((mediaRes.data ?? []) as MediaRow[])
    setLoading(false)
  }, [user])

  useEffect(() => {
    void loadInbox()
    const onFocus = () => void loadInbox()
    window.addEventListener('focus', onFocus)

    const channel = supabase
      .channel('web-inbox')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_runs' }, () => {
        void loadInbox()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_run_events' }, () => {
        void loadInbox()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'agent_questions' }, () => {
        void loadInbox()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drafts' }, () => {
        void loadInbox()
      })
      .subscribe()
    const openCompose = () => setComposeOpen(true)
    window.addEventListener('commitdev:compose', openCompose)

    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('commitdev:compose', openCompose)
      void supabase.removeChannel(channel)
    }
  }, [loadInbox])

  async function handleAnswer(qId: string, answerText?: string) {
    const val = (answerText ?? answers[qId] ?? '').trim()
    if (!val) return
    setBusyId(qId)
    setErrorMsg(null)
    try {
      await supabase
        .from('agent_questions')
        .update({ status: 'answered', answer: val, answered_at: new Date().toISOString() })
        .eq('id', qId)
      await loadInbox()
    } finally {
      setBusyId(null)
    }
  }

  async function handleSkipQuestion(qId: string) {
    setBusyId(qId)
    await supabase.from('agent_questions').update({ status: 'skipped' }).eq('id', qId)
    await loadInbox()
    setBusyId(null)
  }

  async function handleSaveEdit(draft: DraftRecord) {
    const edit = edits[draft.id]
    if (!edit) return
    setBusyId(draft.id)
    setErrorMsg(null)
    const { error } = await supabase
      .from('drafts')
      .update({
        final_content: edit.content,
        title: edit.title || null,
      })
      .eq('id', draft.id)
    if (error) setErrorMsg(error.message)
    await loadInbox()
    setBusyId(null)
  }

  async function handleApprove(draft: DraftRecord, scheduledAt?: string) {
    setBusyId(draft.id)
    setErrorMsg(null)
    try {
      const edit = edits[draft.id]
      if (edit && (edit.content !== draft.final_content || edit.title !== (draft.title ?? ''))) {
        await supabase
          .from('drafts')
          .update({ final_content: edit.content, title: edit.title || null })
          .eq('id', draft.id)
      }
      if (scheduledAt) {
        await supabase
          .from('drafts')
          .update({ scheduled_at: new Date(scheduledAt).toISOString() })
          .eq('id', draft.id)
      }
      await api.approveDraft(draft.id)
      await loadInbox()
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleRegenerate(draftId: string) {
    setBusyId(draftId)
    setErrorMsg(null)
    try {
      await api.regenerateDraft(draftId, redoNotes[draftId])
      await loadInbox()
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleReject(draftId: string) {
    setBusyId(draftId)
    await supabase.from('drafts').update({ status: 'rejected' }).eq('id', draftId)
    await loadInbox()
    setBusyId(null)
  }

  async function handleUploadMedia(draftId: string, file: File) {
    setBusyId(draftId)
    setErrorMsg(null)
    try {
      const { upload_url } = await api.createMediaUploadUrl({
        mime_type: file.type,
        bytes: file.size,
        draft_id: draftId,
        source: 'user',
      })
      const putRes = await fetch(upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      })
      if (!putRes.ok) throw new Error(`Upload failed (${putRes.status})`)
      await loadInbox()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleCompose(e: React.FormEvent) {
    e.preventDefault()
    if (!composeText.trim()) return
    setBusyId('compose')
    setErrorMsg(null)
    try {
      await api.composeDraft({
        platform: composePlatform,
        text: composeText.trim(),
        title: composeTitle.trim() || undefined,
        polish: composePolish,
      })
      setComposeOpen(false)
      setComposeTitle('')
      setComposeText('')
      await loadInbox()
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inbox"
        subtitle="Review agent runs, answer questions, and approve drafts."
        actions={
          <button
            type="button"
            onClick={() => setComposeOpen(true)}
            className="flex h-11 items-center gap-2 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            <PenLine className="h-4 w-4" />
            <span className="hidden sm:inline">Compose</span>
          </button>
        }
      />

      {errorMsg && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-400 hover:text-red-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {runs.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Active Runs
          </h2>
          {runs.map((run) => {
            const latestEvent = events.find((e) => e.run_id === run.id && e.kind !== 'note')
            return (
              <div
                key={run.id}
                className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#111114] px-4 py-3"
              >
                <div className="flex items-center gap-3">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <span>{run.repos?.full_name ?? 'Repository'}</span>
                      <span className="font-mono text-xs text-emerald-300">
                        {run.sha_to.slice(0, 7)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      {latestEvent?.message ?? `Status: ${run.status}`}
                    </p>
                  </div>
                </div>
                <span className="rounded-md bg-zinc-800 px-2 py-0.5 font-mono text-xs text-zinc-300">
                  {run.status}
                </span>
              </div>
            )
          })}
        </section>
      )}

      {questions.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Agent Questions
          </h2>
          {questions.map((q) => (
            <div
              key={q.id}
              className="space-y-3 rounded-xl border border-emerald-500/30 bg-[#111114] p-4"
            >
              <div className="flex items-start gap-2.5">
                <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <p className="text-sm font-medium text-zinc-100">{q.question}</p>
              </div>

              {q.options && q.options.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {q.options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={busyId === q.id}
                      onClick={() => void handleAnswer(q.id, opt)}
                      className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}

              {q.allow_free_text && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={answers[q.id] ?? ''}
                    onChange={(e) => setAnswers((p) => ({ ...p, [q.id]: e.target.value }))}
                    placeholder="Type a short answer..."
                    className="flex-1 rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-1.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busyId === q.id}
                    onClick={() => void handleAnswer(q.id)}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-emerald-400"
                  >
                    Send
                  </button>
                  <button
                    type="button"
                    disabled={busyId === q.id}
                    onClick={() => void handleSkipQuestion(q.id)}
                    className="rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
                  >
                    Skip
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Drafts ({drafts.length})
        </h2>

        {loading ? (
          <SkeletonRows />
        ) : !drafts.length && !runs.length && !questions.length ? (
          <EmptyState
            icon={<Check className="h-5 w-5" />}
            title="All caught up"
            description="Tag a commit with [post] to start a draft."
            action={
              <button
                type="button"
                onClick={() => setComposeOpen(true)}
                className="h-11 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)]"
              >
                Compose
              </button>
            }
          />
        ) : null}

        {drafts.map((draft) => {
          const editState = edits[draft.id] ?? {
            title: draft.title ?? '',
            content: draft.final_content,
          }
          const isDirty =
            editState.content !== draft.final_content || editState.title !== (draft.title ?? '')
          const notes = events.filter((e) => e.run_id === draft.run_id && e.kind === 'note')
          const draftMedia = media.filter((m) => m.draft_id === draft.id)
          const isBusy = busyId === draft.id
          const isFailed = draft.status === 'failed'

          return (
            <article
              key={draft.id}
              className="space-y-4 rounded-xl border border-zinc-800 bg-[#111114] p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PlatformBadge platform={draft.platform} />
                  <a
                    href={`/drafts/${draft.id}`}
                    className="font-mono text-xs text-[var(--mint)] hover:underline"
                  >
                    {draft.id.slice(0, 8)}
                  </a>
                  {draft.is_suggestion && (
                    <span className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-300">
                      Suggested
                    </span>
                  )}
                </div>
                <span className="text-xs text-zinc-500">
                  {new Date(draft.created_at).toLocaleString()}
                </span>
              </div>

              {isFailed && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{draft.error ?? 'Publishing failed without an error message.'}</span>
                </div>
              )}

              {notes.map((n) => (
                <div
                  key={n.id}
                  className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{n.message}</span>
                </div>
              ))}

              {(draft.platform === 'devto' || draft.platform === 'hashnode') && (
                <input
                  type="text"
                  value={editState.title}
                  onChange={(e) =>
                    setEdits((p) => ({
                      ...p,
                      [draft.id]: { ...editState, title: e.target.value },
                    }))
                  }
                  placeholder="Article title"
                  className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2 text-sm font-medium text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  readOnly={isFailed}
                />
              )}

              <textarea
                rows={draft.platform === 'x' ? 4 : 7}
                value={editState.content}
                onChange={(e) =>
                  setEdits((p) => ({
                    ...p,
                    [draft.id]: { ...editState, content: e.target.value },
                  }))
                }
                className="w-full rounded-lg border border-zinc-800 bg-[#18181b] p-3 text-sm leading-relaxed text-zinc-100 focus:border-emerald-500 focus:outline-none"
                readOnly={isFailed}
              />

              {draftMedia.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {draftMedia.map((m) => (
                    <span
                      key={m.id}
                      className="rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-300"
                    >
                      {m.storage_path.split('/').pop()}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleApprove(draft)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {isFailed ? 'Retry Publish' : 'Approve & Publish'}
                  </button>

                  {!isFailed && isDirty && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSaveEdit(draft)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/10"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save Edit
                    </button>
                  )}

                  {!isFailed && (
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800">
                      <ImagePlus className="h-3.5 w-3.5" />
                      Attach Media
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) void handleUploadMedia(draft.id, file)
                        }}
                      />
                    </label>
                  )}
                </div>

                {!isFailed && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="datetime-local"
                      value={scheduleInputs[draft.id] ?? ''}
                      onChange={(e) =>
                        setScheduleInputs((p) => ({ ...p, [draft.id]: e.target.value }))
                      }
                      className="rounded-lg border border-zinc-800 bg-[#18181b] px-2 py-1 text-xs text-zinc-300"
                    />
                    {scheduleInputs[draft.id] && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleApprove(draft, scheduleInputs[draft.id])}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                      >
                        <Calendar className="h-3.5 w-3.5" />
                        Schedule
                      </button>
                    )}

                    <input
                      type="text"
                      value={redoNotes[draft.id] ?? ''}
                      onChange={(e) => setRedoNotes((p) => ({ ...p, [draft.id]: e.target.value }))}
                      placeholder="Redo note..."
                      className="w-32 rounded-lg border border-zinc-800 bg-[#18181b] px-2.5 py-1 text-xs text-zinc-200 placeholder-zinc-500"
                    />
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRegenerate(draft.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Redo
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleReject(draft.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-400 hover:border-red-500/40 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Skip
                    </button>
                  </div>
                )}
              </div>
            </article>
          )
        })}
      </section>

      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={(e) => void handleCompose(e)}
            className="w-full max-w-lg space-y-4 rounded-xl border border-zinc-800 bg-[#111114] p-6"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Compose Draft</h2>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="text-zinc-400 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex gap-2">
              {PLATFORMS.map((pl) => (
                <button
                  key={pl}
                  type="button"
                  onClick={() => setComposePlatform(pl)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium capitalize ${
                    composePlatform === pl
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                      : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {pl}
                </button>
              ))}
            </div>

            {(composePlatform === 'devto' || composePlatform === 'hashnode') && (
              <input
                type="text"
                value={composeTitle}
                onChange={(e) => setComposeTitle(e.target.value)}
                placeholder="Article title"
                className="w-full rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2 text-sm text-zinc-100"
              />
            )}

            <textarea
              rows={6}
              required
              value={composeText}
              onChange={(e) => setComposeText(e.target.value)}
              placeholder="Write your rough notes or post..."
              className="w-full rounded-lg border border-zinc-800 bg-[#18181b] p-3 text-sm text-zinc-100"
            />

            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={composePolish}
                onChange={(e) => setComposePolish(e.target.checked)}
                className="accent-emerald-500"
              />
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Polish with AI to match platform rules
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="rounded-lg border border-zinc-800 px-3.5 py-2 text-xs text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'compose'}
                className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                Create Draft
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
