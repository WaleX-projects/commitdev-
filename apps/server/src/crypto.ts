import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'

const IV_LENGTH = 12
const TAG_LENGTH = 16

function parseKey(base64Key: string): Buffer {
  const buf = Buffer.from(base64Key, 'base64')
  if (buf.length !== 32) {
    throw new Error('Encryption key must be 32 bytes (base64)')
  }
  return buf
}

/**
 * Encrypts plaintext with AES-256-GCM and a random 12-byte IV.
 * Output format: base64(iv || ciphertext || authTag).
 */
export function encryptSecret(plaintext: string, base64Key: string): string {
  const key = parseKey(base64Key)
  const iv = randomBytes(IV_LENGTH)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, ciphertext, tag]).toString('base64')
}

export function decryptSecret(encoded: string, base64Key: string): string {
  const key = parseKey(base64Key)
  const raw = Buffer.from(encoded, 'base64')
  if (raw.length < IV_LENGTH + TAG_LENGTH) {
    throw new Error('Encrypted payload is too short')
  }
  const iv = raw.subarray(0, IV_LENGTH)
  const tag = raw.subarray(raw.length - TAG_LENGTH)
  const ciphertext = raw.subarray(IV_LENGTH, raw.length - TAG_LENGTH)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return plaintext.toString('utf8')
}

export function signHmacState(payload: Record<string, unknown>, base64Key: string): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
  const sig = createHmac('sha256', parseKey(base64Key)).update(data).digest('base64url')
  return `${data}.${sig}`
}

export function verifyHmacState<T extends Record<string, unknown>>(
  token: string,
  base64Key: string,
): T | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [data, sig] = parts
  if (!data || !sig) return null

  const expected = createHmac('sha256', parseKey(base64Key)).update(data).digest('base64url')
  const sigBuf = Buffer.from(sig, 'utf8')
  const expBuf = Buffer.from(expected, 'utf8')
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null
  }
  try {
    return JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as T
  } catch {
    return null
  }
}

export function verifyGitHubSignature(
  payload: Uint8Array,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) return false
  if (!signatureHeader.startsWith('sha256=')) return false
  const receivedHex = signatureHeader.slice('sha256='.length)
  const expectedHex = createHmac('sha256', secret).update(payload).digest('hex')
  const receivedBuf = Buffer.from(receivedHex, 'utf8')
  const expectedBuf = Buffer.from(expectedHex, 'utf8')
  if (receivedBuf.length !== expectedBuf.length) return false
  return timingSafeEqual(receivedBuf, expectedBuf)
}

const USER_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function generateUserCode(length = 8): string {
  const bytes = randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i++) {
    out += USER_CODE_ALPHABET[bytes[i]! % USER_CODE_ALPHABET.length]
  }
  return out
}

export function generateDeviceCode(): string {
  return randomBytes(32).toString('hex')
}
