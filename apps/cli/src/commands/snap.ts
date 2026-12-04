import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as p from '@clack/prompts'
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, MIME_TO_EXT } from '@commitdev/shared'
import { CliError, getAuthenticatedContext, serverRequest } from '../client.ts'
import { EXIT_USER_ERROR } from '../config.ts'
import { theme } from '../theme.ts'
import { detectMimeFromMagicBytes, ensureTty, getCurrentRepoFullName } from '../utils.ts'

async function captureFromSystem(
  mode: 'region' | 'clipboard',
): Promise<{ path: string; cleanup: () => void }> {
  const dir = mkdtempSync(join(tmpdir(), 'cdv-snap-'))
  const outPath = join(dir, 'capture.png')
  const cleanup = () => rmSync(dir, { recursive: true, force: true })

  if (process.platform === 'darwin') {
    if (mode === 'region') {
      const res = Bun.spawnSync(['screencapture', '-i', outPath])
      if (res.exitCode === 0 && existsSync(outPath)) return { path: outPath, cleanup }
    } else {
      const res = Bun.spawnSync([
        'osascript',
        '-e',
        `write (the clipboard as «class PNGf») to (open for access POSIX file "${outPath}" with write permission)`,
      ])
      if (res.exitCode === 0 && existsSync(outPath)) return { path: outPath, cleanup }
    }
  } else if (process.platform === 'win32') {
    const psScript =
      mode === 'clipboard'
        ? `Add-Type -AssemblyName System.Windows.Forms; $img=[System.Windows.Forms.Clipboard]::GetImage(); if($img -eq $null){exit 1}; $img.Save('${outPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`
        : `Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save('${outPath.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png)`
    const res = Bun.spawnSync(['powershell', '-NoProfile', '-Command', psScript])
    if (res.exitCode === 0 && existsSync(outPath)) return { path: outPath, cleanup }
  } else {
    if (mode === 'region') {
      if (Bun.which('grim') && Bun.which('slurp')) {
        const geom = Bun.spawnSync(['slurp'], { stdout: 'pipe' })
        if (geom.exitCode === 0) {
          const g = new TextDecoder().decode(geom.stdout).trim()
          const res = Bun.spawnSync(['grim', '-g', g, outPath])
          if (res.exitCode === 0 && existsSync(outPath)) return { path: outPath, cleanup }
        }
      }
      if (Bun.which('gnome-screenshot')) {
        const res = Bun.spawnSync(['gnome-screenshot', '-a', '-f', outPath])
        if (res.exitCode === 0 && existsSync(outPath)) return { path: outPath, cleanup }
      }
      if (Bun.which('import')) {
        const res = Bun.spawnSync(['import', outPath])
        if (res.exitCode === 0 && existsSync(outPath)) return { path: outPath, cleanup }
      }
    } else if (Bun.which('xclip')) {
      const proc = Bun.spawnSync(['xclip', '-selection', 'clipboard', '-t', 'image/png', '-o'], {
        stdout: 'pipe',
      })
      if (proc.exitCode === 0 && proc.stdout.byteLength > 0) {
        await Bun.write(outPath, proc.stdout)
        return { path: outPath, cleanup }
      }
    }
  }

  cleanup()
  throw new CliError(
    `Could not capture ${mode} on this system. Pass a file path directly: \`cdv snap path/to/image.png\`.`,
    EXIT_USER_ERROR,
  )
}

export async function cmdSnap(filePath?: string, draftIdArg?: string): Promise<void> {
  const ctx = await getAuthenticatedContext()

  let targetDraftId = draftIdArg
  if (!targetDraftId) {
    const fullName = getCurrentRepoFullName()
    let query = ctx.supabase
      .from('drafts')
      .select('id, platform, repos!inner(full_name)')
      .eq('user_id', ctx.userId)
      .eq('status', 'draft')
      .order('created_at', { ascending: false })
      .limit(1)

    if (fullName) {
      query = query.eq('repos.full_name', fullName)
    }
    const { data: latest } = await query.maybeSingle()
    if (!latest) {
      throw new CliError('No pending draft found to attach media to.', EXIT_USER_ERROR)
    }
    targetDraftId = latest.id as string
  }

  let resolvedPath = filePath
  let cleanup: (() => void) | null = null

  if (!resolvedPath) {
    ensureTty('Pass a file path when running `cdv snap` non-interactively.')
    const choice = await p.select({
      message: 'Attach media from:',
      options: [
        { value: 'region', label: 'Capture screen / region' },
        { value: 'clipboard', label: 'Paste image from clipboard' },
        { value: 'file', label: 'Pick a local file' },
      ],
    })
    if (p.isCancel(choice)) return

    if (choice === 'file') {
      const entered = await p.text({ message: 'Path to image or video file:' })
      if (p.isCancel(entered)) return
      resolvedPath = entered.trim()
    } else {
      const captured = await captureFromSystem(choice as 'region' | 'clipboard')
      resolvedPath = captured.path
      cleanup = captured.cleanup
    }
  }

  try {
    if (!existsSync(resolvedPath)) {
      throw new CliError(`File not found: ${resolvedPath}`, EXIT_USER_ERROR)
    }
    const stat = statSync(resolvedPath)
    const rawBytes = new Uint8Array(readFileSync(resolvedPath))
    const mimeType = detectMimeFromMagicBytes(rawBytes)
    if (!mimeType || !MIME_TO_EXT[mimeType]) {
      throw new CliError(
        'Unsupported file format. Supported: png, jpeg, webp, gif, mp4, webm.',
        EXIT_USER_ERROR,
      )
    }
    const limit = mimeType.startsWith('image/') ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES
    if (stat.size > limit) {
      throw new CliError(
        `File size (${stat.size} bytes) exceeds limit (${limit} bytes) for ${mimeType}.`,
        EXIT_USER_ERROR,
      )
    }

    const spin = p.spinner()
    spin.start('Uploading media...')
    const uploadMeta = await serverRequest<{
      media_id: string
      upload_url: string
    }>('/media/upload-url', {
      method: 'POST',
      accessToken: ctx.accessToken,
      body: {
        mime_type: mimeType,
        bytes: stat.size,
        draft_id: targetDraftId,
        source: filePath ? 'user' : 'screenshot',
      },
    })

    const putRes = await fetch(uploadMeta.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: Buffer.from(rawBytes),
    })
    if (!putRes.ok) {
      spin.stop(theme.error('Upload failed.'))
      throw new CliError(`Storage upload failed (${putRes.status})`, EXIT_USER_ERROR)
    }
    spin.stop(
      `${theme.success('Attached')} media ${theme.mint(uploadMeta.media_id.slice(0, 8))} to draft ${theme.mint(targetDraftId.slice(0, 8))}`,
    )
  } finally {
    cleanup?.()
  }
}
