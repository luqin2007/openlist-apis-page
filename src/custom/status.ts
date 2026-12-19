import type { Context } from 'hono'
import type { CustomEnv } from './db'
import { getSyncStatus, setSyncStatus } from './db'

function nullableText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, maxLength)
}

function safeRunUrl(value: unknown): string | null {
  const text = nullableText(value, 500)
  if (!text) return null
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url.toString()
  } catch {
    return null
  }
}

export async function handleGetSyncStatus(c: Context<{ Bindings: CustomEnv }>) {
  const db = c.env.CUSTOM_DB
  if (!db) return c.json({ failed: false, upstreamTag: null, message: null, runUrl: null, updatedAt: null })
  const row = await getSyncStatus(db)
  return c.json({
    failed: Boolean(row?.failed),
    upstreamTag: row?.upstream_tag ?? null,
    message: row?.message ?? null,
    runUrl: row?.run_url ?? null,
    updatedAt: row?.updated_at ?? null,
  })
}

export async function handleSetSyncStatus(c: Context<{ Bindings: CustomEnv }>) {
  const db = c.env.CUSTOM_DB
  if (!db) return c.json({ text: 'CUSTOM_DB binding is not configured' }, 500)

  let body: Record<string, unknown>
  try {
    const parsed = await c.req.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return c.json({ text: 'invalid request body' }, 400)
    }
    body = parsed as Record<string, unknown>
  } catch {
    return c.json({ text: 'invalid request body' }, 400)
  }

  if (typeof body.failed !== 'boolean') {
    return c.json({ text: 'failed must be a boolean' }, 400)
  }

  await setSyncStatus(db, {
    failed: body.failed,
    upstreamTag: nullableText(body.upstreamTag, 200),
    message: nullableText(body.message, 500),
    runUrl: safeRunUrl(body.runUrl),
  })
  return c.json({ ok: true })
}
