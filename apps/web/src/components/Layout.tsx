import { Download, GitBranch, History, Inbox, LogOut, Plug, Settings, Terminal } from 'lucide-react'
import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../lib/auth.tsx'

const NAV_ITEMS = [
  { to: '/', label: 'Inbox', icon: Inbox, end: true },
  { to: '/posts', label: 'Posts', icon: History },
  { to: '/repos', label: 'Repos', icon: GitBranch },
  { to: '/integrations', label: 'Integrations', icon: Plug },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/download', label: 'CLI', icon: Download },
]

export function Layout() {
  const { profile, user, signOut } = useAuth()

  return (
    <div className="flex min-h-screen bg-[#09090b] text-zinc-50">
      <aside className="flex w-60 shrink-0 flex-col border-r border-zinc-800 bg-[#111114] px-3 py-5">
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

      <main className="min-w-0 flex-1 px-6 py-8 lg:px-10">
        <div className="mx-auto max-w-4xl">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
