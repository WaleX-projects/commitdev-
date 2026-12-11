import { AlertTriangle, Check, ClipboardCheck, RefreshCw, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  return (
    <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl leading-[1.2] font-semibold tracking-[-0.01em]">{title}</h1>
        {subtitle && (
          <p className="mt-1 text-sm leading-6 text-[var(--muted-foreground)]">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}

export function StatusPill({
  status,
  tone,
}: {
  status: string
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral'
}) {
  const color =
    tone === 'success'
      ? 'var(--success)'
      : tone === 'warning'
        ? 'var(--warning)'
        : tone === 'danger'
          ? 'var(--destructive)'
          : tone === 'info'
            ? 'var(--info)'
            : 'var(--muted-foreground)'
  return (
    <span
      className="inline-flex h-7 items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-raised)] px-2.5 text-xs"
      style={{ color }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
      {status}
    </span>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="app-card flex min-h-48 flex-col items-center justify-center px-5 py-10 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--accent)]">
        {icon}
      </div>
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1 max-w-md text-sm leading-6 text-[var(--muted-foreground)]">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div
      className="flex items-center justify-between gap-3 rounded-xl border border-[color-mix(in_srgb,var(--destructive)_30%,transparent)] bg-[color-mix(in_srgb,var(--destructive)_10%,transparent)] px-4 py-3 text-sm text-[var(--destructive)]"
      role="alert"
    >
      <span className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        {message}
      </span>
      <button
        type="button"
        onClick={retry}
        className="flex h-11 items-center gap-2 rounded-lg border border-[var(--border)] px-3 text-[var(--foreground)]"
      >
        <RefreshCw className="h-4 w-4" />
        Retry
      </button>
    </div>
  )
}

export function ErrorNotice({
  message,
  onDismiss,
  onRetry,
}: {
  message: string
  onDismiss?: () => void
  onRetry?: () => void
}) {
  return (
    <div
      className="flex items-start gap-3 rounded-xl border border-[color-mix(in_srgb,var(--destructive)_30%,transparent)] bg-[color-mix(in_srgb,var(--destructive)_10%,transparent)] px-4 py-3 text-sm text-[var(--destructive)]"
      role="alert"
      aria-live="assertive"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="min-w-0 flex-1 leading-6">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-[var(--border)] px-2.5 text-xs text-[var(--foreground)] hover:bg-[var(--surface)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-[color-mix(in_srgb,var(--destructive)_12%,transparent)]"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}

export function SkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading content" aria-live="polite">
      {Array.from({ length: count }, (_, index) => `loading-row-${index}`).map((key) => (
        <div
          key={key}
          className="h-24 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface-raised)]"
        />
      ))}
    </div>
  )
}

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function copy() {
    setError(null)
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('Clipboard access is unavailable. Select and copy the command instead.')
    }
  }
  return (
    <div>
      <button
        type="button"
        onClick={() => void copy()}
        className="inline-flex h-11 items-center gap-2 rounded-lg border border-[var(--border)] px-3 text-xs text-[var(--muted-foreground)] hover:border-[var(--border-strong)] hover:text-[var(--foreground)]"
      >
        {copied ? <ClipboardCheck className="h-4 w-4" /> : <Check className="h-4 w-4" />}
        {copied ? 'Copied' : label}
      </button>
      {error && (
        <p className="mt-2 text-xs text-[var(--warning)]" role="status">
          {error}
        </p>
      )}
    </div>
  )
}

export function CharacterCounter({
  value,
  limit,
  xThread = false,
}: {
  value: string
  limit: number
  xThread?: boolean
}) {
  const count = xThread
    ? value
        .split(/(?:^|\n)---(?:\n|$)/)
        .map((post) => post.trim())
        .filter(Boolean)
        .reduce((sum, post) => sum + post.length, 0)
    : value.length
  const ratio = count / limit
  const color =
    ratio >= 1 ? 'var(--destructive)' : ratio >= 0.9 ? 'var(--warning)' : 'var(--muted-foreground)'
  return (
    <span className="tabular text-xs" style={{ color }}>
      {count} / {limit}
    </span>
  )
}
