import { describe, expect, it } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ConfigFileError,
  clearConfigDirectory,
  DEFAULT_PUBLIC_CONFIG,
  fetchPublicServerConfig,
  moveCorruptConfigFileToBackup,
  parseConfigFileContents,
} from './config.ts'
import {
  computeCommitRange,
  HOOK_END_MARKER,
  HOOK_START_MARKER,
  installPrePushHook,
  isPrePushHookInstalled,
  parseGitHubRemote,
  resolveHooksDir,
  runGit,
  uninstallPrePushHook,
} from './git.ts'
import { detectMimeFromMagicBytes, parseScheduleTime, resolveUniquePrefix } from './utils.ts'

describe('CLI configuration', () => {
  it('loads public Supabase settings from the server at runtime', async () => {
    const config = await fetchPublicServerConfig(async (input) => {
      expect(String(input)).toBe(`${DEFAULT_PUBLIC_CONFIG.serverUrl}/get-config`)
      return Response.json({
        config: {
          serverUrl: DEFAULT_PUBLIC_CONFIG.serverUrl,
          supabaseUrl: 'https://project.example.supabase.co',
          supabaseAnonKey: 'current-public-key',
        },
      })
    })

    expect(config).toEqual({
      serverUrl: DEFAULT_PUBLIC_CONFIG.serverUrl,
      supabaseUrl: 'https://project.example.supabase.co',
      supabaseAnonKey: 'current-public-key',
    })
  })

  it('explains how to recover from malformed config JSON', () => {
    expect(() => parseConfigFileContents('{broken json', '/tmp/config.json')).toThrow(
      ConfigFileError,
    )
    expect(() => parseConfigFileContents('{broken json', '/tmp/config.json')).toThrow(
      'cdv config repair',
    )
  })

  it('preserves a malformed config file in a backup during repair', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdv-config-test-'))
    const configPath = join(dir, 'config.json')
    const contents = '{broken json'
    try {
      writeFileSync(configPath, contents, 'utf8')
      const backupPath = moveCorruptConfigFileToBackup(configPath)
      expect(existsSync(configPath)).toBe(false)
      expect(readFileSync(backupPath, 'utf8')).toBe(contents)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('does not back up a valid config file during repair', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdv-config-test-'))
    const configPath = join(dir, 'config.json')
    const contents = JSON.stringify({ serverUrl: 'https://server.example.test' })
    try {
      writeFileSync(configPath, contents, 'utf8')
      expect(() => moveCorruptConfigFileToBackup(configPath)).toThrow('is valid')
      expect(existsSync(configPath)).toBe(true)
      expect(readFileSync(configPath, 'utf8')).toBe(contents)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('removes the whole local config directory on uninstall', () => {
    const parentDir = mkdtempSync(join(tmpdir(), 'cdv-uninstall-test-'))
    const configDir = join(parentDir, 'commitdev')
    try {
      mkdirSync(configDir)
      writeFileSync(join(configDir, 'config.json'), '{}', 'utf8')
      writeFileSync(join(configDir, 'session.json'), '{}', 'utf8')
      writeFileSync(join(configDir, 'config.json.corrupt-backup'), '{}', 'utf8')

      expect(clearConfigDirectory(configDir)).toBe(true)
      expect(existsSync(configDir)).toBe(false)
      expect(clearConfigDirectory(configDir)).toBe(false)
    } finally {
      rmSync(parentDir, { recursive: true, force: true })
    }
  })
})

describe('CLI git helpers', () => {
  it('parses HTTPS and SSH GitHub remote URLs', () => {
    expect(parseGitHubRemote('https://github.com/acme/commitdev.git')).toEqual({
      owner: 'acme',
      name: 'commitdev',
      fullName: 'acme/commitdev',
    })
    expect(parseGitHubRemote('https://github.com/acme/commitdev')).toEqual({
      owner: 'acme',
      name: 'commitdev',
      fullName: 'acme/commitdev',
    })
    expect(parseGitHubRemote('git@github.com:acme/commitdev.git')).toEqual({
      owner: 'acme',
      name: 'commitdev',
      fullName: 'acme/commitdev',
    })
    expect(parseGitHubRemote('ssh://git@github.com/acme/commitdev')).toEqual({
      owner: 'acme',
      name: 'commitdev',
      fullName: 'acme/commitdev',
    })
    expect(parseGitHubRemote('https://gitlab.com/acme/repo.git')).toBeNull()
  })

  it('installs and uninstalls pre-push hook while preserving existing hook content', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdv-hook-test-'))
    try {
      const hookPath = join(dir, 'pre-push')
      writeFileSync(hookPath, '#!/bin/sh\necho "existing hook"\n', 'utf8')

      installPrePushHook(dir)
      expect(isPrePushHookInstalled(dir)).toBe(true)
      const installed = readFileSync(hookPath, 'utf8')
      expect(installed).toContain('echo "existing hook"')
      expect(installed).toContain(HOOK_START_MARKER)
      expect(installed).toContain(HOOK_END_MARKER)

      // Idempotent re-install
      installPrePushHook(dir)
      const reinstalled = readFileSync(hookPath, 'utf8')
      expect(reinstalled.split(HOOK_START_MARKER).length).toBe(2)

      // Uninstall leaves existing content intact
      const removed = uninstallPrePushHook(dir)
      expect(removed).toBe(true)
      expect(isPrePushHookInstalled(dir)).toBe(false)
      const after = readFileSync(hookPath, 'utf8')
      expect(after).toContain('echo "existing hook"')
      expect(after).not.toContain(HOOK_START_MARKER)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('computes commit range for a fresh repo', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cdv-range-test-'))
    try {
      runGit(['init', '-b', 'main'], dir)
      runGit(['config', 'user.email', 'test@example.com'], dir)
      runGit(['config', 'user.name', 'Test'], dir)
      writeFileSync(join(dir, 'a.txt'), 'hello\n', 'utf8')
      runGit(['add', '.'], dir)
      runGit(['commit', '-m', 'init'], dir)

      const hooksDir = resolveHooksDir(dir)
      expect(hooksDir.endsWith('hooks')).toBe(true)

      const range1 = computeCommitRange(dir, 'main')
      expect(range1.shaFrom).toBeNull()
      expect(range1.shaTo.length).toBe(40)

      writeFileSync(join(dir, 'b.txt'), 'world\n', 'utf8')
      runGit(['add', '.'], dir)
      runGit(['commit', '-m', 'second'], dir)

      const range2 = computeCommitRange(dir, 'main')
      expect(range2.shaFrom).toBe(range1.shaTo)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('CLI utilities', () => {
  it('parses schedule times', () => {
    const now = new Date('2026-06-01T10:00:00.000Z')
    const in2h = parseScheduleTime('in 2h', now)
    expect(in2h?.toISOString()).toBe('2026-06-01T12:00:00.000Z')

    const tomorrow = parseScheduleTime('tomorrow 9am', now)
    expect(tomorrow?.getDate()).toBe(2)
    expect(tomorrow?.getHours()).toBe(9)
  })

  it('detects MIME from magic bytes', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    expect(detectMimeFromMagicBytes(png)).toBe('image/png')

    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(detectMimeFromMagicBytes(jpg)).toBe('image/jpeg')

    const bad = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(detectMimeFromMagicBytes(bad)).toBeNull()
  })

  it('resolves unique ID prefixes (min 6 chars)', () => {
    const items = [{ id: 'abcdef123456' }, { id: 'abcdef999999' }]
    expect(() => resolveUniquePrefix(items, 'abcde')).toThrow()
    expect(() => resolveUniquePrefix(items, 'abcdef')).toThrow()
    expect(resolveUniquePrefix(items, 'abcdef1').id).toBe('abcdef123456')
  })
})
