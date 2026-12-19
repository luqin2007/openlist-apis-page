import type { Context } from 'hono'
import type { CustomEnv } from './db'

export type AuthResult = 'ok' | 'unauthorized' | 'not_configured'

export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder()
  const [digestA, digestB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(a)),
    crypto.subtle.digest('SHA-256', encoder.encode(b)),
  ])
  const bytesA = new Uint8Array(digestA)
  const bytesB = new Uint8Array(digestB)
  let diff = 0
  for (let index = 0; index < bytesA.length; index += 1) {
    diff |= bytesA[index] ^ bytesB[index]
  }
  return diff === 0 && a.length === b.length
}

async function compareSecret(envValue: unknown, provided: string): Promise<AuthResult> {
  const expected = typeof envValue === 'string' ? envValue : ''
  if (!expected) return 'not_configured'
  return (await timingSafeEqual(provided, expected)) ? 'ok' : 'unauthorized'
}

export async function authenticateAdmin(c: Context<{ Bindings: CustomEnv }>): Promise<AuthResult> {
  const provided = c.req.header('X-Device-Password') ?? ''
  return await compareSecret(c.env.DEVICE_ADMIN_PASSWORD, provided)
}

export async function authenticateSyncToken(c: Context<{ Bindings: CustomEnv }>): Promise<AuthResult> {
  const header = c.req.header('Authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  const provided = match ? match[1].trim() : ''
  return await compareSecret(c.env.SYNC_STATUS_TOKEN, provided)
}
