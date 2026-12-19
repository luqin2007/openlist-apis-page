export interface D1RunResult<T = Record<string, unknown>> {
  results?: T[]
  success?: boolean
  meta?: {
    changes?: number
    last_row_id?: number
  }
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<D1RunResult<T>>
  run(): Promise<D1RunResult>
}

export interface CustomD1Database {
  prepare(query: string): D1PreparedStatement
}

export interface CustomEnv {
  CUSTOM_DB: CustomD1Database
  DEVICE_ADMIN_PASSWORD?: string
  SYNC_STATUS_TOKEN?: string
  baiduyun_key?: string
  baiduyun_ext?: string
  OPLIST_BAIDUYUN_KEY?: string
  OPLIST_BAIDUYUN_EXT?: string
  MAIN_URLS?: string
  [key: string]: unknown
}

export interface DeviceRow {
  id: number
  name: string
  token: string
  created_at: string
}

export interface BaiduStateRow {
  id: string
  refresh_token: string
  access_token: string | null
  access_expires_at: number | null
  lease_until: number | null
  updated_at: string
}

export interface SyncStatusRow {
  failed: number
  upstream_tag: string | null
  message: string | null
  run_url: string | null
  updated_at: string
}

const DEVICE_TOKEN_PREFIX = 'oldv1_'

let schemaReady: Promise<void> | null = null

export async function ensureSchema(db: CustomD1Database): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS custom_devices (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          token TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL
        )
      `).run()
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS custom_baidu_state (
          id TEXT PRIMARY KEY,
          refresh_token TEXT NOT NULL,
          access_token TEXT,
          access_expires_at INTEGER,
          lease_until INTEGER,
          updated_at TEXT NOT NULL
        )
      `).run()
      await db.prepare(`
        CREATE TABLE IF NOT EXISTS custom_sync_status (
          id TEXT PRIMARY KEY,
          failed INTEGER NOT NULL DEFAULT 0,
          upstream_tag TEXT,
          message TEXT,
          run_url TEXT,
          updated_at TEXT NOT NULL
        )
      `).run()
    })().catch((error) => {
      schemaReady = null
      throw error
    })
  }
  await schemaReady
}

function changesOf(result: D1RunResult): number {
  return Number(result.meta?.changes ?? 0)
}

function nowIso(): string {
  return new Date().toISOString()
}

function randomBytesHex(length: number): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function generateDeviceToken(): string {
  return `${DEVICE_TOKEN_PREFIX}${randomBytesHex(32)}`
}

export function normalizeDeviceName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  if (!name || name.length > 80) return null
  return name
}

export async function listDevices(db: CustomD1Database): Promise<DeviceRow[]> {
  await ensureSchema(db)
  const result = await db.prepare(
    'SELECT id, name, token, created_at FROM custom_devices ORDER BY id DESC',
  ).all<DeviceRow>()
  return result.results ?? []
}

export async function findDeviceByToken(db: CustomD1Database, token: string): Promise<DeviceRow | null> {
  await ensureSchema(db)
  return await db.prepare(
    'SELECT id, name, token, created_at FROM custom_devices WHERE token = ? LIMIT 1',
  ).bind(token).first<DeviceRow>()
}

export async function createDevice(db: CustomD1Database, name: string): Promise<DeviceRow> {
  await ensureSchema(db)
  const token = generateDeviceToken()
  const createdAt = nowIso()
  await db.prepare(
    'INSERT INTO custom_devices (name, token, created_at) VALUES (?, ?, ?)',
  ).bind(name, token, createdAt).run()
  const row = await findDeviceByToken(db, token)
  if (!row) throw new Error('failed to load created device')
  return row
}

export async function deleteDevice(db: CustomD1Database, id: number): Promise<boolean> {
  await ensureSchema(db)
  const result = await db.prepare('DELETE FROM custom_devices WHERE id = ?').bind(id).run()
  return changesOf(result) > 0
}

export async function ensureBaiduState(db: CustomD1Database): Promise<BaiduStateRow | null> {
  await ensureSchema(db)
  const row = await db.prepare(
    'SELECT id, refresh_token, access_token, access_expires_at, lease_until, updated_at FROM custom_baidu_state WHERE id = ?',
  ).bind('baidu').first<BaiduStateRow>()
  if (!row || typeof row.refresh_token !== 'string' || !row.refresh_token.trim()) return null
  return row
}

export async function setBaiduRefreshToken(db: CustomD1Database, refreshToken: string): Promise<void> {
  await ensureSchema(db)
  await db.prepare(`
    INSERT INTO custom_baidu_state (id, refresh_token, access_token, access_expires_at, lease_until, updated_at)
    VALUES ('baidu', ?, NULL, NULL, NULL, ?)
    ON CONFLICT(id) DO UPDATE SET
      refresh_token = excluded.refresh_token,
      access_token = NULL,
      access_expires_at = NULL,
      lease_until = NULL,
      updated_at = excluded.updated_at
  `).bind(refreshToken, nowIso()).run()
}

export async function getBaiduState(db: CustomD1Database): Promise<BaiduStateRow | null> {
  await ensureSchema(db)
  return await db.prepare(
    'SELECT id, refresh_token, access_token, access_expires_at, lease_until, updated_at FROM custom_baidu_state WHERE id = ?',
  ).bind('baidu').first<BaiduStateRow>()
}

export async function acquireBaiduLease(
  db: CustomD1Database,
  now: number,
  leaseUntil: number,
): Promise<boolean> {
  const result = await db.prepare(
    "UPDATE custom_baidu_state SET lease_until = ? WHERE id = 'baidu' AND (lease_until IS NULL OR lease_until < ?)",
  ).bind(leaseUntil, now).run()
  return changesOf(result) > 0
}

export async function updateBaiduTokens(
  db: CustomD1Database,
  accessToken: string,
  accessExpiresAt: number,
  refreshToken: string,
): Promise<void> {
  await db.prepare(
    "UPDATE custom_baidu_state SET access_token = ?, access_expires_at = ?, refresh_token = ?, lease_until = NULL, updated_at = ? WHERE id = 'baidu'",
  ).bind(accessToken, accessExpiresAt, refreshToken, nowIso()).run()
}

export async function releaseBaiduLease(db: CustomD1Database): Promise<void> {
  await db.prepare(
    "UPDATE custom_baidu_state SET lease_until = NULL WHERE id = 'baidu'",
  ).run()
}

export async function getSyncStatus(db: CustomD1Database): Promise<SyncStatusRow | null> {
  await ensureSchema(db)
  return await db.prepare(
    'SELECT failed, upstream_tag, message, run_url, updated_at FROM custom_sync_status WHERE id = ?',
  ).bind('upstream').first<SyncStatusRow>()
}

export async function setSyncStatus(
  db: CustomD1Database,
  status: {
    failed: boolean
    upstreamTag: string | null
    message: string | null
    runUrl: string | null
  },
): Promise<void> {
  await ensureSchema(db)
  await db.prepare(`
    INSERT INTO custom_sync_status (id, failed, upstream_tag, message, run_url, updated_at)
    VALUES ('upstream', ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      failed = excluded.failed,
      upstream_tag = excluded.upstream_tag,
      message = excluded.message,
      run_url = excluded.run_url,
      updated_at = excluded.updated_at
  `).bind(
    status.failed ? 1 : 0,
    status.upstreamTag,
    status.message,
    status.runUrl,
    nowIso(),
  ).run()
}
