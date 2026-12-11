import { ArrowLeft, Terminal } from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth.tsx'

export default function PricingPage() {
  const { signInWithGitHub } = useAuth()

  useEffect(() => {
    document.title = 'Pricing | CommitDev'
  }, [])

  return (
    <div className="min-h-dvh bg-[var(--background)] text-[var(--foreground)]">
      <header className="border-b border-[var(--border)]">
        <nav
          className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-4 sm:px-6"
          aria-label="Main navigation"
        >
          <Link to="/" className="flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[color-mix(in_srgb,var(--primary)_30%,transparent)] bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--accent)]">
              <Terminal className="h-4 w-4" />
            </span>
            Commit<span className="-ml-2 text-[var(--accent)]">Dev</span>
          </Link>
          <Link
            to="/"
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-[var(--border)] px-3 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Home
          </Link>
        </nav>
      </header>

      <main className="mx-auto flex min-h-[calc(100dvh-65px)] max-w-[1120px] items-center justify-center px-4 py-16 sm:px-6">
        <section className="app-card w-full max-w-2xl px-6 py-12 text-center sm:px-12 sm:py-16">
          <span className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs text-[var(--muted-foreground)]">
            Pricing update in progress
          </span>
          <h1 className="mt-6 text-4xl font-semibold tracking-tight sm:text-5xl">
            Pricing is coming soon.
          </h1>
          <p className="mx-auto mt-5 max-w-lg text-base leading-7 text-[var(--muted-foreground)]">
            We don’t have plan details or prices to share yet. We’ll publish them here when they’re
            ready.
          </p>
          <button
            type="button"
            onClick={() => void signInWithGitHub()}
            className="mt-8 h-12 rounded-lg bg-[var(--primary)] px-5 text-sm font-semibold text-[var(--primary-foreground)] hover:brightness-110"
          >
            Get started
          </button>
        </section>
      </main>
    </div>
  )
}
