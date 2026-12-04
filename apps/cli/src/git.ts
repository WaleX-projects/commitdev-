import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

export interface ParsedGitHubRepo {
  owner: string
  name: string
  fullName: string
}

export function parseGitHubRemote(remoteUrl: string): ParsedGitHubRepo | null {
  const trimmed = remoteUrl.trim()
  // HTTPS: https://github.com/owner/repo(.git)
  const httpsMatch = trimmed.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i)
  if (httpsMatch?.[1] && httpsMatch[2]) {
    return {
      owner: httpsMatch[1],
      name: httpsMatch[2],
      fullName: `${httpsMatch[1]}/${httpsMatch[2]}`,
    }
  }
  // SSH: git@github.com:owner/repo(.git) or ssh://git@github.com/owner/repo(.git)
  const sshMatch = trimmed.match(
    /^(?:ssh:\/\/)?git@github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i,
  )
  if (sshMatch?.[1] && sshMatch[2]) {
    return {
      owner: sshMatch[1],
      name: sshMatch[2],
      fullName: `${sshMatch[1]}/${sshMatch[2]}`,
    }
  }
  return null
}

export function runGit(
  args: string[],
  cwd = process.cwd(),
): { ok: boolean; stdout: string; stderr: string } {
  const proc = Bun.spawnSync(['git', ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  return {
    ok: proc.exitCode === 0,
    stdout: new TextDecoder().decode(proc.stdout).trim(),
    stderr: new TextDecoder().decode(proc.stderr).trim(),
  }
}

export function getGitRoot(cwd = process.cwd()): string | null {
  const res = runGit(['rev-parse', '--show-toplevel'], cwd)
  return res.ok && res.stdout ? res.stdout : null
}

export function getOriginRemote(cwd = process.cwd()): string | null {
  const res = runGit(['config', '--get', 'remote.origin.url'], cwd)
  return res.ok && res.stdout ? res.stdout : null
}

export function resolveHooksDir(cwd = process.cwd()): string {
  const res = runGit(['rev-parse', '--git-path', 'hooks'], cwd)
  if (!res.ok || !res.stdout) {
    throw new Error('Not a git repository')
  }
  return resolve(cwd, res.stdout)
}

export const HOOK_START_MARKER = '# >>> commitdev >>>'
export const HOOK_END_MARKER = '# <<< commitdev <<<'

const HOOK_BODY = `${HOOK_START_MARKER}
if command -v cdv >/dev/null 2>&1; then
  while read local_ref local_sha remote_ref remote_sha; do
    case "$local_sha" in
      0000000000000000000000000000000000000000|"") continue ;;
    esac
    case "$local_ref" in
      refs/heads/*)
        cdv hook push --local-sha "$local_sha" --remote-sha "$remote_sha" --ref "$local_ref" >/dev/null 2>&1 </dev/null &
        ;;
    esac
  done
fi
${HOOK_END_MARKER}`

export function installPrePushHook(hooksDir: string): string {
  if (!existsSync(hooksDir)) {
    mkdirSync(hooksDir, { recursive: true })
  }
  const hookPath = join(hooksDir, 'pre-push')
  let content = ''
  if (existsSync(hookPath)) {
    const existing = readFileSync(hookPath, 'utf8')
    const cleaned = removeHookBlock(existing).trimEnd()
    content = cleaned ? `${cleaned}\n\n${HOOK_BODY}\n` : `#!/bin/sh\n${HOOK_BODY}\n`
  } else {
    content = `#!/bin/sh\n${HOOK_BODY}\n`
  }

  writeFileSync(hookPath, content, { encoding: 'utf8', mode: 0o755 })
  if (process.platform !== 'win32') {
    chmodSync(hookPath, 0o755)
  }
  return hookPath
}

export function removeHookBlock(content: string): string {
  const regex = new RegExp(`\\n?${HOOK_START_MARKER}[\\s\\S]*?${HOOK_END_MARKER}\\n?`, 'g')
  return content.replace(regex, '\n').replace(/^\n+/, '')
}

export function uninstallPrePushHook(hooksDir: string): boolean {
  const hookPath = join(hooksDir, 'pre-push')
  if (!existsSync(hookPath)) return false
  const existing = readFileSync(hookPath, 'utf8')
  if (!existing.includes(HOOK_START_MARKER)) return false

  const remaining = removeHookBlock(existing).trim()
  if (!remaining || remaining === '#!/bin/sh') {
    unlinkSync(hookPath)
  } else {
    writeFileSync(hookPath, `${remaining}\n`, 'utf8')
  }
  return true
}

export function isPrePushHookInstalled(hooksDir: string): boolean {
  const hookPath = join(hooksDir, 'pre-push')
  if (!existsSync(hookPath)) return false
  const content = readFileSync(hookPath, 'utf8')
  return content.includes(HOOK_START_MARKER) && content.includes(HOOK_END_MARKER)
}

export function computeCommitRange(
  cwd: string,
  defaultBranch = 'main',
): { shaFrom: string | null; shaTo: string; branch: string } {
  const head = runGit(['rev-parse', 'HEAD'], cwd)
  if (!head.ok || !head.stdout) {
    throw new Error('Could not resolve HEAD commit')
  }
  const shaTo = head.stdout
  const branchRes = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
  const branch = branchRes.ok && branchRes.stdout ? branchRes.stdout : defaultBranch

  const mergeBase = runGit(['merge-base', 'HEAD', `origin/${defaultBranch}`], cwd)
  if (mergeBase.ok && mergeBase.stdout && mergeBase.stdout !== shaTo) {
    return { shaFrom: mergeBase.stdout, shaTo, branch }
  }

  const parent = runGit(['rev-parse', 'HEAD~1'], cwd)
  if (parent.ok && parent.stdout) {
    return { shaFrom: parent.stdout, shaTo, branch }
  }

  return { shaFrom: null, shaTo, branch }
}

export function getCommitMessages(cwd: string, shaFrom: string | null, shaTo: string): string[] {
  const range = shaFrom && !/^0+$/.test(shaFrom) ? `${shaFrom}..${shaTo}` : shaTo
  const res = runGit(['log', '--format=%B%x1e', '-n', '50', range], cwd)
  if (!res.ok || !res.stdout) return []
  return res.stdout
    .split('\x1e')
    .map((m) => m.trim())
    .filter(Boolean)
}
