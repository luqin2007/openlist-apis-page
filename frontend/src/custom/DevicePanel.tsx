import { useCallback, useEffect, useState } from 'react'
import { App, Button, Divider, Drawer, Input, List, Popconfirm, Space, Typography } from 'antd'
import { CopyOutlined, DeleteOutlined, KeyOutlined, LockOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons'
import { copyText } from '../lib/clipboard'

interface DeviceRecord {
  id: number
  name: string
  token: string
  createdAt: string
}

const API_BASE = '/baiduyun/custom'

function formatCreatedAt(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export default function DevicePanel() {
  const { message } = App.useApp()
  const [open, setOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [devices, setDevices] = useState<DeviceRecord[]>([])
  const [deviceName, setDeviceName] = useState('')
  const [baiduConfigured, setBaiduConfigured] = useState(false)
  const [refreshTokenInput, setRefreshTokenInput] = useState('')
  const [savingRefreshToken, setSavingRefreshToken] = useState(false)
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  const request = useCallback(async (path: string, init: RequestInit, pwd: string) => {
    const headers = new Headers(init.headers)
    headers.set('X-Device-Password', pwd)
    if (init.body) headers.set('Content-Type', 'application/json')
    const response = await fetch(`${API_BASE}${path}`, { ...init, headers })
    const data = (await response.json().catch(() => null)) as unknown
    if (!response.ok) {
      const text = data && typeof data === 'object' && 'text' in data
        ? String((data as { text?: unknown }).text ?? '')
        : ''
      throw new Error(text || `请求失败（HTTP ${response.status}）`)
    }
    return data
  }, [])

  const loadDevices = useCallback(async (pwd: string): Promise<DeviceRecord[]> => {
    const data = await request('/devices', { method: 'GET' }, pwd)
    return Array.isArray(data) ? (data as DeviceRecord[]) : []
  }, [request])

  const loadBaiduState = useCallback(async (pwd: string): Promise<boolean> => {
    const data = await request('/baidu-state', { method: 'GET' }, pwd)
    return Boolean(data && typeof data === 'object' && 'configured' in data &&
      (data as { configured?: unknown }).configured)
  }, [request])

  useEffect(() => {
    if (!open || !password) return
    let cancelled = false
    setLoading(true)
    setError('')
    Promise.all([loadDevices(password), loadBaiduState(password)])
      .then(([list, configured]) => {
        if (cancelled) return
        setDevices(list)
        setBaiduConfigured(configured)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '加载设备列表失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, password, loadDevices, loadBaiduState])

  const handleUnlock = async () => {
    if (!passwordInput.trim()) {
      message.warning('请输入管理密码')
      return
    }
    setLoading(true)
    setError('')
    try {
      const [list, configured] = await Promise.all([
        loadDevices(passwordInput),
        loadBaiduState(passwordInput),
      ])
      setPassword(passwordInput)
      setPasswordInput('')
      setDevices(list)
      setBaiduConfigured(configured)
    } catch (err: unknown) {
      const text = err instanceof Error ? err.message : '解锁失败'
      setError(text)
      message.error(text)
    } finally {
      setLoading(false)
    }
  }

  const handleRefresh = async () => {
    if (!password) return
    setLoading(true)
    setError('')
    try {
      const [list, configured] = await Promise.all([
        loadDevices(password),
        loadBaiduState(password),
      ])
      setDevices(list)
      setBaiduConfigured(configured)
    } catch (err: unknown) {
      const text = err instanceof Error ? err.message : '刷新失败'
      setError(text)
      message.error(text)
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = async () => {
    const name = deviceName.trim()
    if (!name) {
      message.warning('请输入设备名')
      return
    }
    if (!password) return
    setCreating(true)
    setError('')
    try {
      const created = (await request('/devices', {
        method: 'POST',
        body: JSON.stringify({ name }),
      }, password)) as DeviceRecord
      setDevices((prev) => [created, ...prev])
      setDeviceName('')
      message.success('设备 Token 已生成')
    } catch (err: unknown) {
      const text = err instanceof Error ? err.message : '创建设备失败'
      setError(text)
      message.error(text)
    } finally {
      setCreating(false)
    }
  }

  const handleSaveRefreshToken = async () => {
    if (!password) return
    const refreshToken = refreshTokenInput.trim()
    if (!refreshToken) {
      message.warning('请输入百度刷新令牌')
      return
    }
    setSavingRefreshToken(true)
    setError('')
    try {
      await request('/baidu-refresh-token', {
        method: 'PUT',
        body: JSON.stringify({ refreshToken }),
      }, password)
      setRefreshTokenInput('')
      setBaiduConfigured(true)
      message.success('百度刷新令牌已保存')
    } catch (err: unknown) {
      const text = err instanceof Error ? err.message : '保存百度刷新令牌失败'
      setError(text)
      message.error(text)
    } finally {
      setSavingRefreshToken(false)
    }
  }

  const handleDelete = async (id: number) => {
    if (!password) return
    setError('')
    try {
      await request(`/devices/${id}`, { method: 'DELETE' }, password)
      setDevices((prev) => prev.filter((device) => device.id !== id))
      message.success('设备已删除')
    } catch (err: unknown) {
      const text = err instanceof Error ? err.message : '删除设备失败'
      setError(text)
      message.error(text)
    }
  }

  const handleCopy = async (token: string) => {
    const ok = await copyText(token)
    if (ok) message.success('已复制设备 Token')
    else message.error('复制失败')
  }

  const handleLock = () => {
    setPassword('')
    setDevices([])
    setBaiduConfigured(false)
    setRefreshTokenInput('')
    setError('')
    setPasswordInput('')
  }

  const apiUrl = `${window.location.origin}/baiduyun/custom/renewapi`

  return (
    <>
      <Button
        type="primary"
        icon={<KeyOutlined />}
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed',
          right: 24,
          bottom: 24,
          zIndex: 900,
          boxShadow: '0 8px 24px rgba(14, 165, 233, 0.35)',
        }}
      >
        设备令牌
      </Button>

      <Drawer
        title="设备令牌管理"
        width={560}
        open={open}
        onClose={() => setOpen(false)}
        destroyOnClose={false}
      >
        {!password ? (
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
              创建和查看设备 Token 需要管理密码。密码由部署时的 Cloudflare Secret
              {' '}DEVICE_ADMIN_PASSWORD 配置，只保存在当前页面内存中。
            </Typography.Paragraph>
            <Input.Password
              prefix={<LockOutlined />}
              placeholder="请输入管理密码"
              value={passwordInput}
              onChange={(event) => setPasswordInput(event.target.value)}
              onPressEnter={() => {
                void handleUnlock()
              }}
            />
            <Button type="primary" loading={loading} onClick={() => void handleUnlock()}>
              解锁
            </Button>
            {error && <Typography.Text type="danger">{error}</Typography.Text>}
          </Space>
        ) : (
          <Space direction="vertical" size="middle" style={{ width: '100%' }}>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0, wordBreak: 'break-all' }}>
              OpenList 百度网盘存储：开启“使用在线 API”，API 地址填
              {' '}<Typography.Text code copyable={false}>{apiUrl}</Typography.Text>，
              刷新令牌填对应设备的 Token。
            </Typography.Paragraph>

            <Space direction="vertical" size="small" style={{ width: '100%' }}>
              <Typography.Text strong>百度授权</Typography.Text>
              <Typography.Text type={baiduConfigured ? 'success' : 'warning'}>
                {baiduConfigured ? '已绑定百度刷新令牌' : '尚未绑定百度刷新令牌'}
              </Typography.Text>
              <Space.Compact style={{ width: '100%' }}>
                <Input.Password
                  placeholder="粘贴真实百度 refresh_token（仅首次或更换授权时）"
                  value={refreshTokenInput}
                  onChange={(event) => setRefreshTokenInput(event.target.value)}
                  onPressEnter={() => {
                    void handleSaveRefreshToken()
                  }}
                />
                <Button
                  type="primary"
                  loading={savingRefreshToken}
                  onClick={() => void handleSaveRefreshToken()}
                >
                  保存
                </Button>
              </Space.Compact>
              <Typography.Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
                真实刷新令牌只保存在 Worker 的 D1 中，设备端只会拿到设备 Token；刷新时使用
                {' '}baiduyun_key / baiduyun_ext（或 OPLIST_BAIDUYUN_KEY / OPLIST_BAIDUYUN_EXT）调用百度 OAuth。
              </Typography.Paragraph>
            </Space>

            <Divider style={{ margin: 0 }} />

            <Space style={{ width: '100%' }} wrap>
              <Input
                placeholder="设备名（例如：家里的电脑）"
                value={deviceName}
                maxLength={80}
                onChange={(event) => setDeviceName(event.target.value)}
                onPressEnter={() => {
                  void handleCreate()
                }}
                style={{ width: 300 }}
              />
              <Button
                type="primary"
                icon={<PlusOutlined />}
                loading={creating}
                onClick={() => void handleCreate()}
              >
                新建设备
              </Button>
              <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void handleRefresh()}>
                刷新
              </Button>
              <Button onClick={handleLock}>锁定</Button>
            </Space>

            {error && <Typography.Text type="danger">{error}</Typography.Text>}

            <List
              loading={loading}
              dataSource={devices}
              locale={{ emptyText: '还没有设备 Token，请先创建一个' }}
              renderItem={(device) => (
                <List.Item
                  key={device.id}
                  actions={[
                    <Button
                      key="copy"
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => void handleCopy(device.token)}
                    >
                      复制
                    </Button>,
                    <Popconfirm
                      key="delete"
                      title="删除这个设备的 Token？"
                      description="删除后该设备无法再通过当前 Worker 刷新令牌。"
                      okText="删除"
                      cancelText="取消"
                      onConfirm={() => void handleDelete(device.id)}
                    >
                      <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                        删除
                      </Button>
                    </Popconfirm>,
                  ]}
                >
                  <List.Item.Meta
                    title={device.name}
                    description={
                      <Space direction="vertical" size={4} style={{ width: '100%' }}>
                        <Typography.Text
                          code
                          copyable={false}
                          style={{ wordBreak: 'break-all', whiteSpace: 'normal' }}
                        >
                          {device.token}
                        </Typography.Text>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          创建时间：{formatCreatedAt(device.createdAt)}
                        </Typography.Text>
                      </Space>
                    }
                  />
                </List.Item>
              )}
            />
          </Space>
        )}
      </Drawer>
    </>
  )
}
