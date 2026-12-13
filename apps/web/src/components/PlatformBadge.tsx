import type { Platform } from '@commitdev/shared'

const LABELS: Record<Platform, { name: string; color: string }> = {
  linkedin: { name: 'LinkedIn', color: 'var(--info)' },
  x: { name: 'X', color: 'var(--foreground)' },
  devto: { name: 'Dev.to', color: 'var(--accent)' },
  hashnode: { name: 'Hashnode', color: 'var(--accent)' },
  bluesky: { name: 'Bluesky', color: 'var(--info)' },
}

export function PlatformBadge({ platform }: { platform: Platform }) {
  const cfg = LABELS[platform]
  return (
    <span
      className="inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium"
      style={{
        color: cfg.color,
        borderColor: `color-mix(in srgb, ${cfg.color} 30%, transparent)`,
        background: `color-mix(in srgb, ${cfg.color} 10%, transparent)`,
      }}
    >
      {cfg.name}
    </span>
  )
}
