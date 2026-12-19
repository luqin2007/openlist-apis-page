import { useEffect, useState } from 'react'

interface SyncStatus {
  failed: boolean
  upstreamTag: string | null
  message: string | null
  runUrl: string | null
  updatedAt: string | null
}

const STATUS_URL = '/baiduyun/custom/sync-status'
const POLL_INTERVAL_MS = 60_000

export default function UpstreamSyncBanner() {
  const [status, setStatus] = useState<SyncStatus | null>(null)

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      try {
        const response = await fetch(STATUS_URL, { cache: 'no-store' })
        if (!response.ok) return
        const data = (await response.json()) as Partial<SyncStatus>
        if (cancelled) return
        setStatus({
          failed: Boolean(data.failed),
          upstreamTag: typeof data.upstreamTag === 'string' ? data.upstreamTag : null,
          message: typeof data.message === 'string' ? data.message : null,
          runUrl: typeof data.runUrl === 'string' ? data.runUrl : null,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
        })
      } catch {
        // 状态接口不可用时不影响主页面
      }
    }

    void load()
    const timer = window.setInterval(() => {
      void load()
    }, POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [])

  if (!status?.failed) return null

  return (
    <div
      role="alert"
      style={{
        width: '100%',
        background: '#dc2626',
        color: '#fff',
        padding: '10px 16px',
        fontSize: 13,
        lineHeight: 1.5,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        boxSizing: 'border-box',
      }}
    >
      <strong>上游发行版自动合并/部署失败，当前 Worker 仍运行旧版本。</strong>
      {status.upstreamTag && <span>上游发行版：{status.upstreamTag}</span>}
      {status.message && <span>原因：{status.message}</span>}
      {status.runUrl && (
        <a
          href={status.runUrl}
          target="_blank"
          rel="noreferrer"
          style={{ color: '#fff', textDecoration: 'underline', fontWeight: 600 }}
        >
          查看 GitHub Actions 运行记录
        </a>
      )}
    </div>
  )
}
