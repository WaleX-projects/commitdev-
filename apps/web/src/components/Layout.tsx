import {
  DollarSign,
  Download,
  GitBranch,
  History,
  Inbox,
  LogOut,
  Menu,
  PenLine,
  Plug,
  Settings,
  Terminal,
} from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth.tsx'
import { Modal } from './Modal.tsx'
import { ErrorNotice } from './Shared.tsx'

const NAV_ITEMS = [
  { to: '/', label: 'Inbox', icon: Inbox, end: true },
  { to: '/posts', label: 'Posts', icon: History },
  { to: '/repos', label: 'Repos', icon: GitBranch },
  { to: '/integrations', label: 'Integrations', icon: Plug },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/download', label: 'CLI', icon: Download },
  { to: '/pricing', label: 'Pricing', icon: DollarSign },
]

export function Layout({ children }: { children?: React.ReactNode }) {
  const { profile, user, signOut, authError, clearAuthError } = useAuth()
  const [moreOpen, setMoreOpen] = useState(false)
  const location = useLocation()

  return (
    <div className="flex min-h-dvh bg-[var(--background)] text-[var(--foreground)]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] px-3 py-5 lg:flex">
        <div className="mb-6 flex items-center gap-2.5 px-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Terminal className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-zinc-50">
              Commit<span className="text-emerald-400">Dev</span>
            </div>
            <div className="font-mono text-[11px] text-zinc-500">cdv inbox</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/25'
                      : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>

        <div className="mt-4 border-t border-zinc-800 pt-4">
          <div className="flex items-center justify-between px-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-zinc-200">
                {profile?.github_login ?? user?.email ?? 'Developer'}
              </div>
              <div className="font-mono text-[11px] text-zinc-500">
                {profile?.auto_publish ? 'auto-publish on' : 'manual approve'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              title="Sign out"
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-16 flex-col items-center border-r border-[var(--border)] bg-[var(--surface)] py-5 md:flex lg:hidden">
        <div
          className="mb-6 flex h-10 w-10 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--accent)] ring-1 ring-[color-mix(in_srgb,var(--primary)_30%,transparent)]"
          title="CommitDev"
        >
          <Terminal className="h-5 w-5" />
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) =>
                  `flex h-11 w-11 items-center justify-center rounded-lg ${isActive ? 'bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--accent)] ring-1 ring-[color-mix(in_srgb,var(--primary)_30%,transparent)]' : 'text-[var(--muted-foreground)] hover:bg-[var(--surface-raised)] hover:text-[var(--foreground)]'}`
                }
              >
                <Icon className="h-5 w-5" />
                <span className="sr-only">{item.label}</span>
              </NavLink>
            )
          })}
        </nav>
        <button
          type="button"
          onClick={() => void signOut()}
          title="Sign out"
          aria-label="Sign out"
          className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--surface-raised)]"
        >
          <LogOut className="h-5 w-5" />
        </button>
      </aside>

      <header
        className="fixed inset-x-0 top-0 z-40 flex h-[calc(48px+env(safe-area-inset-top))] items-end justify-between border-b border-[var(--border)] bg-[var(--surface)] px-4 pb-2 md:hidden"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <NavLink
          to="/"
          className="flex items-center gap-2 font-semibold"
          aria-label="CommitDev inbox"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--primary)_14%,transparent)] text-[var(--accent)] ring-1 ring-[color-mix(in_srgb,var(--primary)_30%,transparent)]">
            <Terminal className="h-4 w-4" />
          </span>
          <span>
            Commit<span className="text-[var(--accent)]">Dev</span>
          </span>
        </NavLink>
        {location.pathname === '/' && (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('commitdev:compose'))}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--primary)] text-[var(--primary-foreground)]"
            aria-label="Compose"
          >
            <PenLine className="h-5 w-5" />
          </button>
        )}
      </header>

      <main className="min-w-0 flex-1 pb-[calc(72px+env(safe-area-inset-bottom))] pt-[calc(64px+env(safe-area-inset-top))] md:ml-16 md:pb-8 md:pt-8 lg:ml-60 lg:px-8">
        <div className="mx-auto px-4 md:px-6 lg:px-0 lg:max-w-[960px]">
          {children ?? <Outlet />}
        </div>
      </main>

      {authError && (
        <div className="fixed inset-x-4 top-[calc(60px+env(safe-area-inset-top))] z-[70] mx-auto max-w-xl shadow-xl">
          <ErrorNotice message={authError} onDismiss={clearAuthError} />
        </div>
      )}

      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex h-[calc(56px+env(safe-area-inset-bottom))] items-start justify-around border-t border-[var(--border)] bg-[var(--surface)] px-1 pt-1 pb-[env(safe-area-inset-bottom)] md:hidden"
        aria-label="Mobile navigation"
      >
        {[
          { to: '/', label: 'Inbox', icon: Inbox, end: true },
          { to: '/posts', label: 'Posts', icon: History },
          { to: '/repos', label: 'Repos', icon: GitBranch },
          { to: '/integrations', label: 'Integrations', icon: Plug },
        ].map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex h-12 min-w-14 flex-col items-center justify-center gap-0.5 text-[11px] ${isActive ? 'text-[var(--accent)]' : 'text-[var(--muted-foreground)]'}`
              }
            >
              <Icon className="h-5 w-5" />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className="flex h-12 min-w-14 flex-col items-center justify-center gap-0.5 text-[11px] text-[var(--muted-foreground)]"
          aria-label="Open more menu"
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <Modal
          title="More"
          description="Manage your account and tools."
          onClose={() => setMoreOpen(false)}
        >
          <div className="space-y-1">
            <NavLink
              to="/settings"
              onClick={() => setMoreOpen(false)}
              className="flex h-12 items-center gap-3 rounded-lg px-3 text-sm hover:bg-[var(--surface-raised)]"
            >
              <Settings className="h-5 w-5" />
              Settings
            </NavLink>
            <NavLink
              to="/download"
              onClick={() => setMoreOpen(false)}
              className="flex h-12 items-center gap-3 rounded-lg px-3 text-sm hover:bg-[var(--surface-raised)]"
            >
              <Download className="h-5 w-5" />
              CLI
            </NavLink>
            <NavLink
              to="/pricing"
              onClick={() => setMoreOpen(false)}
              className="flex h-12 items-center gap-3 rounded-lg px-3 text-sm hover:bg-[var(--surface-raised)]"
            >
              <DollarSign className="h-5 w-5" />
              Pricing
            </NavLink>
            <div className="mt-2 border-t border-[var(--border)] pt-2">
              <div className="px-3 py-2 text-sm text-[var(--muted-foreground)]">
                {profile?.github_login ?? user?.email ?? 'Developer'}
              </div>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex h-12 w-full items-center gap-3 rounded-lg px-3 text-sm text-[var(--destructive)]"
              >
                <LogOut className="h-5 w-5" />
                Sign out
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
