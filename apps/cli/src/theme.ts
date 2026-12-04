export const PALETTE = {
  primary: '#10b981',
  accent: '#34d399',
  mint: '#6ee7b7',
  muted: '#a1a1aa',
  dim: '#71717a',
  success: '#4ade80',
  warning: '#fbbf24',
  error: '#f87171',
} as const

export type ColorRole = keyof typeof PALETTE

const ANSI_256_MAP: Record<ColorRole, number> = {
  primary: 36,
  accent: 42,
  mint: 85,
  muted: 248,
  dim: 243,
  success: 84,
  warning: 220,
  error: 203,
}

const ANSI_16_MAP: Record<ColorRole, string> = {
  primary: '\x1b[32m',
  accent: '\x1b[36m',
  mint: '\x1b[92m',
  muted: '\x1b[90m',
  dim: '\x1b[90m',
  success: '\x1b[32m',
  warning: '\x1b[33m',
  error: '\x1b[31m',
}

let noColorFlag = false

export function setNoColor(disabled: boolean): void {
  noColorFlag = disabled
}

export function isColorDisabled(): boolean {
  return noColorFlag || Boolean(process.env.NO_COLOR) || !process.stdout.isTTY
}

type ColorLevel = 'none' | '16' | '256' | 'truecolor'

function detectColorLevel(): ColorLevel {
  if (isColorDisabled()) return 'none'
  const colorterm = (process.env.COLORTERM ?? '').toLowerCase()
  if (colorterm === 'truecolor' || colorterm === '24bit') return 'truecolor'
  const term = (process.env.TERM ?? '').toLowerCase()
  if (term.includes('256color')) return '256'
  return '16'
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '')
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return [r, g, b]
}

export function paint(role: ColorRole, text: string): string {
  const level = detectColorLevel()
  if (level === 'none') return text
  if (level === 'truecolor') {
    const [r, g, b] = hexToRgb(PALETTE[role])
    return `\x1b[38;2;${r};${g};${b}m${text}\x1b[0m`
  }
  if (level === '256') {
    return `\x1b[38;5;${ANSI_256_MAP[role]}m${text}\x1b[0m`
  }
  return `${ANSI_16_MAP[role]}${text}\x1b[0m`
}

export const theme = {
  primary: (t: string) => paint('primary', t),
  accent: (t: string) => paint('accent', t),
  mint: (t: string) => paint('mint', t),
  muted: (t: string) => paint('muted', t),
  dim: (t: string) => paint('dim', t),
  success: (t: string) => paint('success', t),
  warning: (t: string) => paint('warning', t),
  error: (t: string) => paint('error', t),
}
