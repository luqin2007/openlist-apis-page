import type { Context } from 'hono'
import { Requests } from '../shares/request'
import type { CustomEnv } from './db'
import {
  acquireBaiduLease,
  ensureBaiduState,
  findDeviceByToken,
  getBaiduState,
  releaseBaiduLease,
  updateBaiduTokens,
} from './db'

const BAIDU_TOKEN_URL = 'https://openapi.baidu.com/oauth/2.0/token'
const ACCESS_TOKEN_SAFETY_MARGIN_MS = 60_000
const LEASE_MS = 20_000
const REFRESH_WAIT_ATTEMPTS = 15
const REFRESH_WAIT_INTERVAL_MS = 500

interface BaiduTokenResponse {
  access_token?: unknown
  refresh_token?: unknown
  expires_in?: unknown
  error?: unknown
  error_description?: unknown
  text?: unknown
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isAccessTokenUsable(state: { access_token: string | null; access_expires_at: number | null }): boolean {
  return Boolean(
    state.access_token &&
    state.access_expires_at &&
    state.access_expires_at - ACCESS_TOKEN_SAFETY_MARGIN_MS > Date.now(),
  )
}

function errorText(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (value instanceof Error && value.message) return value.message
  if (value && typeof value === 'object' && 'text' in value) {
    const text = (value as { text?: unknown }).text
    if (typeof text === 'string' && text.trim()) return text.trim()
  }
  return fallback
}

function readEnv(c: Context<{ Bindings: CustomEnv }>, ...names: string[]): string {
  for (const name of names) {
    const value = c.env[name]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

async function refreshBaiduToken(
  c: Context<{ Bindings: CustomEnv }>,
  refreshToken: string,
): Promise<{ accessToken: string; refreshToken: string; expiresAt: number } | { error: string }> {
  const clientId = readEnv(c, 'baiduyun_key', 'OPLIST_BAIDUYUN_KEY')
  const clientSecret = readEnv(c, 'baiduyun_ext', 'OPLIST_BAIDUYUN_EXT')
  if (!clientId || !clientSecret) {
    return { error: 'Baidu client credentials are not configured' }
  }

  const params: Record<string, string> = {
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  }
  const result = (await Requests(c, params, BAIDU_TOKEN_URL, 'GET', false, undefined, 'json')) as BaiduTokenResponse | null

  if (!result || typeof result !== 'object') {
    return { error: 'failed to refresh Baidu token' }
  }
  if (typeof result.access_token !== 'string' || !result.access_token ||
    typeof result.refresh_token !== 'string' || !result.refresh_token) {
    return {
      error: errorText(result.error_description ?? result.error ?? result.text, 'failed to refresh Baidu token'),
    }
  }

  const expiresInSeconds = Number(result.expires_in)
  const expiresAt = Date.now() + (Number.isFinite(expiresInSeconds) && expiresInSeconds > 0 ? expiresInSeconds * 1000 : 30 * 24 * 60 * 60 * 1000)
  return {
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    expiresAt,
  }
}

export async function handleBaiduRenew(c: Context<{ Bindings: CustomEnv }>) {
  const db = c.env.CUSTOM_DB
  if (!db) return c.json({ text: 'CUSTOM_DB binding is not configured' }, 500)

  const deviceToken = c.req.query('refresh_ui') ?? ''
  if (!deviceToken) return c.json({ text: 'missing device token' }, 401)

  const device = await findDeviceByToken(db, deviceToken)
  if (!device) return c.json({ text: 'invalid device token' }, 401)

  let state = await ensureBaiduState(db)
  if (!state) {
    return c.json({ text: '百度刷新令牌尚未绑定，请先在设备令牌面板中设置' }, 500)
  }

  if (isAccessTokenUsable(state)) {
    return c.json({
      access_token: state.access_token,
      refresh_token: deviceToken,
    })
  }

  const now = Date.now()
  const acquired = await acquireBaiduLease(db, now, now + LEASE_MS)
  if (!acquired) {
    for (let attempt = 0; attempt < REFRESH_WAIT_ATTEMPTS; attempt += 1) {
      await sleep(REFRESH_WAIT_INTERVAL_MS)
      state = await getBaiduState(db)
      if (state && isAccessTokenUsable(state)) {
        return c.json({
          access_token: state.access_token,
          refresh_token: deviceToken,
        })
      }
    }
    return c.json({ text: 'Baidu token refresh is busy, please retry' }, 503)
  }

  try {
    // Re-read after acquiring the lease in case another request just finished.
    state = await ensureBaiduState(db)
    if (!state) {
      await releaseBaiduLease(db)
      return c.json({ text: '百度刷新令牌尚未绑定，请先在设备令牌面板中设置' }, 500)
    }
    if (isAccessTokenUsable(state)) {
      await releaseBaiduLease(db)
      return c.json({
        access_token: state.access_token,
        refresh_token: deviceToken,
      })
    }

    const refreshed = await refreshBaiduToken(c, state.refresh_token)
    if ('error' in refreshed) {
      await releaseBaiduLease(db)
      return c.json({ text: refreshed.error }, 500)
    }

    await updateBaiduTokens(db, refreshed.accessToken, refreshed.expiresAt, refreshed.refreshToken)
    return c.json({
      access_token: refreshed.accessToken,
      refresh_token: deviceToken,
    })
  } catch (error) {
    await releaseBaiduLease(db).catch(() => undefined)
    return c.json({ text: errorText(error, 'failed to refresh Baidu token') }, 500)
  }
}
