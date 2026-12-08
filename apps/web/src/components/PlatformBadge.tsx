import type { Platform } from '@commitdev/shared'

const LABELS: Record<Platform, { name: string; classes: string }> = {
  linkedin: {
    name: 'LinkedIn',
    classes: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  },
  x: {
    name: 'X',
    classes: 'border-zinc-500/40 bg-zinc-800/80 text-zinc-200',
  },
  devto: {
    name: 'Dev.to',
    classes: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  hashnode: {
    name: 'Hashnode',
    classes: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300',
  },
}

export function PlatformBadge({ platform }: { platform: Platform }) {
  const cfg = LABELS[platform]
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${cfg.classes}`}
    >
      {cfg.name}
    </span>
  )
}
