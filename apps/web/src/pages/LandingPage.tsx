import { ChevronDown, Copy, Github, Menu, ShieldCheck, Terminal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Modal } from '../components/Modal.tsx'
import { ErrorNotice } from '../components/Shared.tsx'
import { useAuth } from '../lib/auth.tsx'

const FAQ = [
  [
    'Does it publish without asking?',
    'No. Every post waits for your approval. Auto-publish is an opt-in setting and only applies to commits you tagged.',
  ],
  ['Which platforms are supported?', 'LinkedIn, X, Bluesky, Dev.to and Hashnode.'],
  [
    'Does it read my private repos?',
    'Only repos you explicitly link. For private repos, posts never include more than a few lines of code.',
  ],
  [
    'Do I have to change how I use Git?',
    'No. You keep using git commit and git push. You only add a tag when you want a post.',
  ],
  [
    'Can I edit what it writes?',
    'Always. Edit in the terminal or here, and it learns your style from your edits.',
  ],
] as const

export default function LandingPage() {
  const { signInWithGitHub, authError, clearAuthError } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [platform, setPlatform] = useState<'X' | 'LinkedIn' | 'Bluesky' | 'Dev.to'>('LinkedIn')
  const [answer, setAnswer] = useState<'yes' | 'no' | 'skip'>('yes')
  const [copyFeedback, setCopyFeedback] = useState<{ message: string; error: boolean } | null>(null)

  useEffect(() => {
    document.title = 'CommitDev: turn commits into posts'
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) entry.target.classList.add('is-visible')
        }),
      { threshold: 0.15 },
    )
    document.querySelectorAll('.reveal').forEach((el) => {
      observer.observe(el)
    })
    return () => observer.disconnect()
  }, [])

  const macLinux =
    'curl -fsSL https://raw.githubusercontent.com/WaleX-projects/commitdev-/main/scripts/install.sh | sh'
  const windows =
    'irm https://raw.githubusercontent.com/WaleX-projects/commitdev-/main/scripts/install.ps1 | iex'

  function scrollInstall() {
    document.getElementById('install')?.scrollIntoView({ behavior: 'smooth' })
  }

  function navigateSection(sectionId: string) {
    setMenuOpen(false)
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' })
  }

  async function copyCommand(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopyFeedback({ message: 'Copied to clipboard.', error: false })
    } catch {
      setCopyFeedback({
        message: 'Clipboard access is unavailable. Select and copy the command instead.',
        error: true,
      })
    }
  }

  return (
    <div className="min-h-dvh overflow-hidden bg-[var(--background)] text-[var(--foreground)]">
      {authError && (
        <div className="fixed inset-x-4 top-4 z-[70] mx-auto max-w-xl shadow-xl">
          <ErrorNotice message={authError} onDismiss={clearAuthError} />
        </div>
      )}
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--background)_92%,transparent)] backdrop-blur">
        <nav
          className="mx-auto flex h-16 max-w-[1120px] items-center justify-between px-4 sm:px-6"
          aria-label="Main navigation"
        >
          <a href="/" className="flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[color-mix(in_srgb,var(--primary)_30%,transparent)] bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--accent)]">
              <Terminal className="h-4 w-4" />
            </span>
            Commit<span className="-ml-2 text-[var(--accent)]">Dev</span>
          </a>
          <div className="hidden items-center gap-6 md:flex">
            <a
              className="text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              href="#how"
            >
              How it works
            </a>
            <a
              className="text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              href="#trust"
            >
              Trust
            </a>
            <a
              className="text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              href="#install"
            >
              Install
            </a>
            <a
              className="text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
              href="/pricing"
            >
              Pricing
            </a>
            <button
              type="button"
              onClick={() => void signInWithGitHub()}
              className="h-11 px-2 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => void signInWithGitHub()}
              className="h-11 rounded-lg bg-[var(--primary)] px-4 text-sm font-semibold text-[var(--primary-foreground)]"
            >
              Get started
            </button>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="flex h-11 w-11 items-center justify-center md:hidden"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
        </nav>
      </header>

      {menuOpen && (
        <Modal title="Menu" description="Explore CommitDev." onClose={() => setMenuOpen(false)}>
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => navigateSection('how')}
              className="block w-full rounded-lg px-3 py-3 text-left hover:bg-[var(--surface)]"
            >
              How it works
            </button>
            <button
              type="button"
              onClick={() => navigateSection('trust')}
              className="block w-full rounded-lg px-3 py-3 text-left hover:bg-[var(--surface)]"
            >
              Trust
            </button>
            <button
              type="button"
              onClick={() => navigateSection('install')}
              className="block w-full rounded-lg px-3 py-3 text-left hover:bg-[var(--surface)]"
            >
              Install
            </button>
            <a
              href="/pricing"
              onClick={() => setMenuOpen(false)}
              className="block w-full rounded-lg px-3 py-3 text-left hover:bg-[var(--surface)]"
            >
              Pricing
            </a>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false)
                void signInWithGitHub()
              }}
              className="mt-2 h-12 w-full rounded-lg bg-[var(--primary)] font-semibold text-[var(--primary-foreground)] hover:brightness-110"
            >
              Continue with GitHub
            </button>
          </div>
        </Modal>
      )}

      <main>
        <section className="hero relative overflow-hidden py-16 sm:py-24 lg:py-32">
          <div className="relative mx-auto max-w-[1120px] px-4 sm:px-6">
            <div className="pointer-events-none absolute left-1/2 top-0 h-[420px] w-[620px] -translate-x-1/2 rounded-full bg-[var(--primary)] opacity-[0.08] blur-[100px]" />
            <div className="relative mx-auto max-w-3xl text-center">
              <span className="inline-flex h-8 items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs text-[var(--muted-foreground)]">
                For developers who build in public
              </span>





              <h1 className="mt-6 text-4xl leading-[1.12] font-semibold tracking-[-0.02em] sm:text-5xl lg:text-[64px]">
                Writing the post takes longer than the fix.
                <span className="mt-4 block text-2xl font-medium text-[var(--accent)] sm:text-3xl">
                  You ship code. The posts write themselves.
                </span>
              </h1>
              <p className="mx-auto mt-6 max-w-2xl text-base leading-7 text-[var(--muted-foreground)] sm:text-lg">
                Tag a commit. CommitDev reads your work, asks you a question or two from the
                terminal, and drafts the post. You approve it. That's it.
              </p>
              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void signInWithGitHub()}
                  className="flex h-12 items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-5 text-sm font-semibold text-[var(--primary-foreground)]"
                >
                  <Github className="h-4 w-4" />
                  Continue with GitHub
                </button>
                <button
                  type="button"
                  onClick={scrollInstall}
                  className="h-12 rounded-lg border border-[var(--border)] px-5 text-sm font-medium hover:border-[var(--border-strong)]"
                >
                  Install the CLI
                </button>
              </div>
            </div>
            <div className="relative mx-auto mt-12 max-w-3xl reveal">
              <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_8px_30px_rgba(0,0,0,.35)]">
                <div className="flex h-10 items-center gap-2 border-b border-[var(--border)] px-4">
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--dim)]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--dim)]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[var(--dim)]" />
                </div>
                <div className="space-y-2 overflow-x-auto p-4 font-mono text-xs leading-6 sm:text-sm">
                  <div>$ git commit -m "fix: sessions expired after 15 minutes [post]"</div>
                  
                  <div>$ git push</div>
                  <div className="text-[var(--accent)]">commitdev: [post] found. Reading this push:</div>
                  <div className="pl-4">
                    <span className="text-[var(--success)]">✓</span> 3 commits
                  </div>
                  <div className="pl-8 text-[var(--muted-foreground)]">
                    fix: sessions expired after 15 minutes <span className="text-[var(--accent)]">[post]</span>
                  </div>
                  <div className="pl-8 text-[var(--muted-foreground)]">refactor: extract session helper</div>
                  <div className="pl-8 text-[var(--muted-foreground)]">test: add session expiry regression test</div>
                  <div className="pl-4">
                    <span className="text-[var(--success)]">✓</span> code changes in 4 files
                  </div>
                  <div className="pl-4">
                    <span className="text-[var(--success)]">✓</span> pull request, README and your recent posts
                  </div>
                  <div className="text-[var(--accent)]">commitdev: 1 question for you. Run cdv</div>            </div>
              </div>
              <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-4 sm:p-5">
                <div className="mb-3 flex items-center gap-2">
                  <span className="text-xs text-[var(--muted-foreground)]">Sample draft</span>
                  <span className="rounded-full border border-[var(--info)]/30 bg-[var(--info)]/10 px-2 py-0.5 text-xs text-[var(--info)]">
                    LinkedIn
                  </span>
                </div>
                <p className="text-sm leading-6">
                  Users kept getting logged out every 15 minutes. The cause turned out to be one
                  timezone assumption in our session check. Fixed it, added a test, and shipped it
                  this afternoon.
                </p>
                <p className="mt-3 text-sm text-[var(--accent)]">#BuildInPublic #WebDev</p>
              </div>
            </div>
          </div>
        </section>

        <section className="border-y border-[var(--border)] px-4 py-16 text-center sm:py-20">
          <h2 className="reveal mx-auto max-w-3xl text-3xl leading-tight font-semibold sm:text-4xl">
            The hard part of building in public isn't building.
          </h2>
          <p className="reveal mx-auto mt-4 max-w-xl text-base leading-7 text-[var(--muted-foreground)]">
            It's stopping to write about it. So the work ships, and nobody hears about it.
          </p>
        </section>

        <section id="how" className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6 sm:py-24">
          <div className="grid gap-8 lg:grid-cols-2">
            <div className="space-y-16 lg:sticky lg:top-24 lg:h-fit">
              {[
                [
                  'Tag a commit.',
                  'Add [post] to any commit message. Keep using Git exactly as you do today.',
                  '$ git commit -m "Fix session expiry [post]"',
                ],
                [
                  'Answer one question.',
                  "The agent reads your history and diff. If something matters and the code can't tell it, it asks you, right in the terminal.",
                  'Did this fix a bug users reported?',
                ],
                [
                  'Review and approve.',
                  'Edit the draft, add a screenshot, and approve. Nothing is published until you say so.',
                  'Approve & Publish',
                ],
              ].map(([title, body, visual], i) => (
                <article key={title} className="reveal">
                  <span className="text-xs font-medium text-[var(--accent)]">0{i + 1}</span>
                  <h3 className="mt-2 text-2xl font-semibold">{title}</h3>
                  <p className="mt-3 max-w-md text-base leading-7 text-[var(--muted-foreground)]">
                    {body}
                  </p>
                  <div className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 font-mono text-xs sm:text-sm">
                    {i === 0 ? (
                      <>
                        {'$ git commit -m "Fix session expiry '}
                        <span className="text-[var(--accent)]">[post]</span>
                        {'"'}
                      </>
                    ) : (
                      visual
                    )}
                  </div>
                </article>
              ))}
            </div>
            <div className="hidden space-y-6 lg:block">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="reveal flex min-h-72 items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6"
                >
                  <div className="w-full">
                    {i === 0 ? (
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-5 font-mono text-sm">
                        $ git commit -m "Fix session expiry{' '}
                        <span className="text-[var(--accent)]">[post]</span>"
                      </div>
                    ) : i === 1 ? (
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-5">
                        <p className="text-sm">commitdev: Did this fix a bug users reported?</p>
                        <div className="mt-4 flex gap-2">
                          <span className="rounded-lg border border-[var(--primary)] bg-[var(--primary)]/10 px-3 py-2 text-xs">
                            Yes, users reported it
                          </span>
                          <span className="rounded-lg border border-[var(--border)] px-3 py-2 text-xs">
                            Skip
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-5">
                        <div className="mb-3 aspect-video rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-raised)]" />
                        <div className="h-11 w-full rounded-lg bg-[var(--primary)] text-center text-sm leading-[44px] font-semibold text-[var(--primary-foreground)]">
                          Approve &amp; Publish
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="border-y border-[var(--border)] px-4 py-16 sm:px-6 sm:py-20">
          <div className="mx-auto max-w-3xl text-center reveal">
            <h2 className="text-3xl font-semibold sm:text-4xl">It asks before it guesses.</h2>
            <div className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left">
              <p className="font-mono text-sm">commitdev: Did this fix a bug users reported?</p>
              <fieldset className="mt-4 flex flex-col gap-2 sm:flex-row">
                <legend className="sr-only">Sample answer</legend>
                {(['yes', 'no', 'skip'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={answer === key}
                    onClick={() => setAnswer(key)}
                    className={`h-11 rounded-lg border px-3 text-left text-sm ${answer === key ? 'border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--accent)]' : 'border-[var(--border)]'}`}
                  >
                    {key === 'yes'
                      ? 'Yes, users reported it'
                      : key === 'no'
                        ? 'No, I found it myself'
                        : 'Skip'}
                  </button>
                ))}
              </fieldset>
            </div>
            <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface-raised)] p-5 text-left">
              <span className="text-xs text-[var(--warning)]">Sample</span>
              <p className="mt-2 text-sm leading-6">
                {answer === 'yes'
                  ? 'Users reported being logged out every 15 minutes. We traced it to a timezone assumption and shipped a fix.'
                  : answer === 'no'
                    ? 'A timezone assumption in our session check could expire sessions early. We found it during a review, fixed it, and added a test.'
                    : 'We fixed session expiry caused by a timezone assumption and shipped it with a regression test.'}
              </p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6 sm:py-24">
          <h2 className="reveal mx-auto max-w-2xl text-center text-3xl font-semibold sm:text-4xl">
            Same commit. The right post for each place.
          </h2>
          <div className="mx-auto mt-8 max-w-3xl reveal">
            <div
              role="tablist"
              className="grid grid-cols-4 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1"
            >
              {(['X', 'LinkedIn', 'Bluesky', 'Dev.to'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={platform === p}
                  onClick={() => setPlatform(p)}
                  className={`h-11 rounded-md text-sm ${platform === p ? 'bg-[var(--surface-raised)] text-[var(--foreground)]' : 'text-[var(--muted-foreground)]'}`}
                >
                  {p}
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              className="mt-3 min-h-40 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6"
            >
              <span className="text-xs text-[var(--warning)]">Sample</span>
              {platform === 'X' ? (
                <p className="mt-3 text-sm leading-6">
                  Fixed a timezone bug that was logging users out every 15 minutes. Added a
                  regression test and shipped it.{' '}
                  <span className="text-[var(--accent)]">#BuildInPublic</span>
                </p>
              ) : platform === 'LinkedIn' ? (
                <p className="mt-3 text-sm leading-6">
                  Users kept getting logged out every 15 minutes.
                  <br />
                  <br />
                  The cause was a timezone assumption in our session check. Fixed it, added a test,
                  and shipped it this afternoon.
                </p>
              ) : platform === 'Bluesky' ? (
                <p className="mt-3 text-sm leading-6">
                  Fixed a session bug and added a regression test. The useful part wasn’t a
                  complicated fix—it was finding the timezone assumption behind it.
                </p>
              ) : (
                <>

                  <h4 className="mt-4 text-sm font-semibold">What went wrong</h4>
                  <p className="mt-1 text-sm leading-6 text-[var(--muted-foreground)]">
                    The session check compared expiry times without accounting for the user's timezone.
                  </p>
                  <p className="mt-3 text-sm leading-6">
                    Users kept getting logged out every 15 minutes.
                  </p>
                  <p className="mt-2 text-sm leading-6">## What went wrong</p>
                </>
              )}
            </div>
          </div>
        </section>

        <section id="trust" className="border-y border-[var(--border)] px-4 py-16 sm:px-6 sm:py-20">
          <div className="mx-auto max-w-[1120px]">
            <h2 className="reveal text-center text-3xl font-semibold sm:text-4xl">
              Built so it never embarrasses you.
            </h2>
            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              {[
                [
                  'You approve everything',
                  'Nothing is published unless you approve it. Suggestions from untagged pushes are never auto-published.',
                ],
                [
                  'Secrets stay secret',
                  'Drafts are scanned for keys and tokens, and a match blocks publishing.',
                ],
                [
                  'Private code stays private',
                  'For private repos, posts never include more than a few lines of code.',
                ],
                [
                  'Your credentials are encrypted',
                  'Platform tokens are encrypted on the server and never exposed to the browser.',
                ],
              ].map((item) => {
                const [title, body] = item as [string, string]
                return (
                  <article key={title} className="reveal app-card p-5">
                    <ShieldCheck className="h-5 w-5 text-[var(--accent)]" />
                    <h3 className="mt-4 font-semibold">{title}</h3>
                    <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">{body}</p>
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        <section id="install" className="mx-auto max-w-[1120px] px-4 py-16 sm:px-6 sm:py-24">
          <h2 className="reveal text-center text-3xl font-semibold sm:text-4xl">
            Two minutes to set up.
          </h2>
          {copyFeedback?.error && (
            <div className="mx-auto mt-4 max-w-xl">
              <ErrorNotice message={copyFeedback.message} onDismiss={() => setCopyFeedback(null)} />
            </div>
          )}
          {copyFeedback && !copyFeedback.error && (
            <p className="mt-3 text-center text-sm text-[var(--success)]" role="status">
              {copyFeedback.message}
            </p>
          )}
          <div className="mt-8 grid gap-4 lg:grid-cols-2">
            <div className="app-card p-4 sm:p-5">
              {(
                [
                  ['cdv init', 'Link this repo once'],
                  ['cdv', 'Your inbox of drafts and questions'],
                  ['cdv snap', 'Attach a screenshot'],
                ] as [string, string][]
              ).map(([cmd, desc]) => (
                <div
                  key={cmd}
                  className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-3 last:border-0"
                >
                  <div>
                    <code className="text-sm text-[var(--accent)]">{cmd}</code>
                    <p className="mt-1 text-xs text-[var(--muted-foreground)]">{desc}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyCommand(cmd)}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[var(--border)]"
                    aria-label={`Copy ${cmd}`}
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="app-card p-4 sm:p-5">
              <p className="mb-2 text-xs text-[var(--muted-foreground)]">macOS / Linux</p>
              <button
                type="button"
                onClick={() => void copyCommand(macLinux)}
                className="flex h-12 w-full items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-left font-mono text-xs"
              >
                <span className="truncate">{macLinux}</span>
                <Copy className="h-4 w-4 shrink-0" />
              </button>
              <p className="mb-2 mt-4 text-xs text-[var(--muted-foreground)]">Windows</p>
              <button
                type="button"
                onClick={() => void copyCommand(windows)}
                className="flex h-12 w-full items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-left font-mono text-xs"
              >
                <span className="truncate">{windows}</span>
                <Copy className="h-4 w-4 shrink-0" />
              </button>
            </div>
          </div>
        </section>

        <section className="border-t border-[var(--border)] px-4 py-16 sm:px-6">
          <div className="mx-auto max-w-3xl">
            <h2 className="reveal text-center text-3xl font-semibold">FAQ</h2>
            <div className="mt-8 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4">
              {FAQ.map(([q, a]) => (
                <details key={q} className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-medium">
                    <span>{q}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="pb-4 text-sm leading-6 text-[var(--muted-foreground)]">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-4 py-20 text-center sm:py-24">
          <h2 className="reveal text-3xl font-semibold sm:text-4xl">
            Your next commit could be a post.
          </h2>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => void signInWithGitHub()}
              className="flex h-12 items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-5 text-sm font-semibold text-[var(--primary-foreground)]"
            >
              <Github className="h-4 w-4" />
              Continue with GitHub
            </button>
            <button
              type="button"
              onClick={scrollInstall}
              className="h-12 rounded-lg border border-[var(--border)] px-5 text-sm font-medium"
            >
              Install the CLI
            </button>
          </div>
        </section>
      </main>
      <footer className="border-t border-[var(--border)] px-4 py-6">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-4 text-sm text-[var(--muted-foreground)] sm:flex-row sm:items-center sm:justify-between">
          <a href="/" className="font-semibold text-[var(--foreground)]">
            Commit<span className="text-[var(--accent)]">Dev</span>
          </a>
          <div className="flex gap-5">
            <button
              type="button"
              onClick={() => void signInWithGitHub()}
              className="hover:text-[var(--foreground)]"
            >
              Sign in
            </button>
            <a href="#install" className="hover:text-[var(--foreground)]">
              Install
            </a>
            <a href="/pricing" className="hover:text-[var(--foreground)]">
              Pricing
            </a>
            <span>© {new Date().getFullYear()} CommitDev</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
