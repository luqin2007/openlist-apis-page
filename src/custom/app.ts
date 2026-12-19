import { Hono, type Context } from 'hono'
import { authenticateAdmin, authenticateSyncToken, type AuthResult } from './auth'
import { handleBaiduRenew } from './baidu'
import type { DeviceRow, CustomEnv } from './db'
import {
  createDevice,
  deleteDevice,
  getBaiduState,
  listDevices,
  normalizeDeviceName,
  setBaiduRefreshToken,
} from './db'
import { handleGetSyncStatus, handleSetSyncStatus } from './status'

export const customApp = new Hono<{ Bindings: CustomEnv }>()

function deviceDto(row: DeviceRow) {
  return {
    id: row.id,
    name: row.name,
    token: row.token,
    createdAt: row.created_at,
  }
}

function adminError(c: Context<{ Bindings: CustomEnv }>, result: AuthResult) {
  if (result === 'not_configured') {
    return c.json({ text: 'DEVICE_ADMIN_PASSWORD is not configured' }, 503)
  }
  return c.json({ text: 'unauthorized' }, 401)
}

customApp.get('/baiduyun/custom/renewapi', handleBaiduRenew)

customApp.get('/baiduyun/custom/baidu-state', async (c) => {
  const auth = await authenticateAdmin(c)
  if (auth !== 'ok') return adminError(c, auth)

  const db = c.env.CUSTOM_DB
  if (!db) return c.json({ text: 'CUSTOM_DB binding is not configured' }, 500)
  const row = await getBaiduState(db)
  return c.json({
    configured: Boolean(row && typeof row.refresh_token === 'string' && row.refresh_token.trim()),
    updatedAt: row?.updated_at ?? null,
  })
})

customApp.put('/baiduyun/custom/baidu-refresh-token', async (c) => {
  const auth = await authenticateAdmin(c)
  if (auth !== 'ok') return adminError(c, auth)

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

  const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken.trim() : ''
  if (!refreshToken) return c.json({ text: '百度刷新令牌不能为空' }, 400)
  if (refreshToken.length > 4096) return c.json({ text: '百度刷新令牌过长' }, 400)

  await setBaiduRefreshToken(db, refreshToken)
  return c.json({ ok: true })
})

customApp.get('/baiduyun/custom/devices', async (c) => {
  const auth = await authenticateAdmin(c)
  if (auth !== 'ok') return adminError(c, auth)

  const db = c.env.CUSTOM_DB
  if (!db) return c.json({ text: 'CUSTOM_DB binding is not configured' }, 500)
  const rows = await listDevices(db)
  return c.json(rows.map(deviceDto))
})

customApp.post('/baiduyun/custom/devices', async (c) => {
  const auth = await authenticateAdmin(c)
  if (auth !== 'ok') return adminError(c, auth)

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

  const name = normalizeDeviceName(body.name)
  if (!name) return c.json({ text: '设备名不能为空且不超过 80 个字符' }, 400)

  const created = await createDevice(db, name)
  return c.json(deviceDto(created), 201)
})

customApp.delete('/baiduyun/custom/devices/:id', async (c) => {
  const auth = await authenticateAdmin(c)
  if (auth !== 'ok') return adminError(c, auth)

  const db = c.env.CUSTOM_DB
  if (!db) return c.json({ text: 'CUSTOM_DB binding is not configured' }, 500)

  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id) || id <= 0) return c.json({ text: 'invalid device id' }, 400)

  const deleted = await deleteDevice(db, id)
  if (!deleted) return c.json({ text: '设备不存在' }, 404)
  return c.json({ ok: true })
})

customApp.get('/baiduyun/custom/sync-status', handleGetSyncStatus)

customApp.post('/baiduyun/custom/sync-status', async (c) => {
  const auth = await authenticateSyncToken(c)
  if (auth === 'not_configured') return c.json({ text: 'SYNC_STATUS_TOKEN is not configured' }, 503)
  if (auth === 'unauthorized') return c.json({ text: 'unauthorized' }, 401)
  return await handleSetSyncStatus(c)
})
