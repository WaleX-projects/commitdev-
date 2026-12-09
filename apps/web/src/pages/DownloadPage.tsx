import { Download, Terminal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { CopyButton, PageHeader } from '../components/Shared.tsx'
import { api } from '../lib/api.ts'

export function DownloadPage() {
  const [latest, setLatest] = useState<{
    version: string
    downloads: Record<string, string>
  } | null>(null)

  useEffect(() => {
    void api
      .getCliLatest()
      .then(setLatest)
      .catch(() => setLatest(null))
  }, [])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Install CommitDev CLI"
        subtitle="Standalone binary (cdv / commitdev) with no Node or runtime required."
      />

      <div className="space-y-4 rounded-xl border border-zinc-800 bg-[#111114] p-5">
        <div>
          <div className="mb-1.5 text-xs font-medium text-zinc-400">macOS / Linux</div>
          <div className="mb-2">
            <CopyButton value="curl -fsSL https://raw.githubusercontent.com/commitdev/commitdev/main/scripts/install.sh | sh" />
          </div>
          <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-[#09090b] p-3 font-mono text-xs text-emerald-300">
            curl -fsSL https://raw.githubusercontent.com/commitdev/commitdev/main/scripts/install.sh
            | sh
          </pre>
        </div>

        <div>
          <div className="mb-1.5 text-xs font-medium text-zinc-400">Windows (PowerShell)</div>
          <div className="mb-2">
            <CopyButton value="irm https://raw.githubusercontent.com/commitdev/commitdev/main/scripts/install.ps1 | iex" />
          </div>
          <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-[#09090b] p-3 font-mono text-xs text-emerald-300">
            irm https://raw.githubusercontent.com/commitdev/commitdev/main/scripts/install.ps1 | iex
          </pre>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-zinc-800 bg-[#111114] p-5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Terminal className="h-4 w-4 text-emerald-400" />
          <span>Direct Binaries {latest ? `(v${latest.version})` : ''}</span>
        </div>
        {latest && Object.keys(latest.downloads).length > 0 ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(latest.downloads).map(([target, url]) => (
              <a
                key={target}
                href={url}
                className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#18181b] px-3 py-2 text-xs text-zinc-200 hover:border-emerald-500/40"
              >
                <span className="font-mono">{target}</span>
                <Download className="h-3.5 w-3.5 text-emerald-400" />
              </a>
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            Configure <code className="text-zinc-300">CLI_DOWNLOAD_BASE_URL</code> on the server to
            list direct release binaries.
          </p>
        )}
      </div>
    </div>
  )
}
