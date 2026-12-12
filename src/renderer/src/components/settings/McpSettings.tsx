import { useCallback, useEffect, useState } from 'react'
import type { McpServerConfig, McpServerStatus } from '@shared/types'
import { MCP_PRESETS, presetToServer, type McpPreset } from '@shared/mcpPresets'
import { Field, Notice, Toggle, errorMessage } from './controls'

const STATE_LABELS: Record<string, string> = {
  connecting: '连接中',
  ready: '就绪',
  error: '失败',
  disabled: '已停用'
}

interface McpSettingsProps {
  onOpenDataDir: () => void
}

export function McpSettings({ onOpenDataDir }: McpSettingsProps): React.JSX.Element {
  const [statuses, setStatuses] = useState<McpServerStatus[]>([])
  const [editing, setEditing] = useState<McpServerConfig | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setStatuses(await window.qxai.mcp.list())
    } catch {
      // Ignore transient failures while servers restart.
    }
  }, [])

  useEffect(() => {
    void refresh()
    return window.qxai.mcp.onChanged(() => {
      void refresh()
    })
  }, [refresh])

  const startNew = (): void => {
    setEditing({
      id: `mcp-${crypto.randomUUID()}`,
      name: '',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\'],
      env: {},
      enabled: true,
      cwd: ''
    })
    setIsNew(true)
    setNotice(null)
  }

  const startEdit = async (status: McpServerStatus): Promise<void> => {
    const appConfig = await window.qxai.config.get()
    const server = appConfig.mcpServers.find((item) => item.id === status.id)
    if (!server) return
    setEditing(structuredClone(server))
    setIsNew(false)
    setNotice(null)
  }

  const save = async (): Promise<void> => {
    if (!editing) return
    if (!editing.command.trim()) {
      setNotice({ kind: 'error', text: '启动命令不能为空' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      await window.qxai.mcp.upsert({ ...editing, name: editing.name.trim() || editing.command })
      setEditing(null)
      setNotice({ kind: 'success', text: '已保存，MCP 服务器正在重启' })
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string): Promise<void> => {
    setBusy(true)
    try {
      await window.qxai.mcp.remove(id)
      setDeletingId(null)
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const addPreset = async (preset: McpPreset): Promise<void> => {
    setBusy(true)
    setNotice(null)
    try {
      const config = await window.qxai.config.get()
      const existing = config.mcpServers.find((item) => item.id === preset.id)
      if (existing) {
        setEditing(structuredClone(existing))
        setIsNew(false)
        setNotice({ kind: 'success', text: `${preset.name} 已存在，请在编辑中检查配置` })
        return
      }
      await window.qxai.mcp.upsert(presetToServer(preset))
      setNotice({
        kind: 'success',
        text: preset.requiresKey
          ? `已添加 ${preset.name}，请在环境变量中填写 API Key`
          : `已添加 ${preset.name}，正在连接`
      })
      await refresh()
      if (preset.requiresKey) {
        const next = await window.qxai.config.get()
        const server = next.mcpServers.find((item) => item.id === preset.id)
        if (server) {
          setEditing(structuredClone(server))
          setIsNew(false)
        }
      }
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const restart = async (id: string): Promise<void> => {
    setBusy(true)
    try {
      await window.qxai.mcp.restart(id)
      await refresh()
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  if (editing) {
    return (
      <div className="settings-body mcp-form">
        <div className="mcp-form-head">
          <span>{isNew ? '添加 MCP 服务器' : `编辑：${editing.name || editing.command}`}</span>
          <button type="button" className="mini" onClick={() => setEditing(null)}>
            返回列表
          </button>
        </div>
        <div className="form-grid">
          <Field label="名称" hint="用于区分服务器">
            <input
              value={editing.name}
              placeholder="desktop-commander"
              onChange={(event) => setEditing({ ...editing, name: event.target.value })}
            />
          </Field>
          <Field label="启动命令" hint="如 npx、node、python">
            <input
              value={editing.command}
              placeholder="npx"
              spellCheck={false}
              onChange={(event) => setEditing({ ...editing, command: event.target.value })}
            />
          </Field>
        </div>
        <Field label="参数" hint="每行一个参数">
          <textarea
            rows={4}
            value={editing.args.join('\n')}
            spellCheck={false}
            placeholder={'-y\n@wonderwhy-er/desktop-commander@latest'}
            onChange={(event) =>
              setEditing({
                ...editing,
                args: event.target.value.split('\n').map((line) => line.trim()).filter(Boolean)
              })
            }
          />
        </Field>
        <Field label="环境变量" hint="每行 KEY=VALUE；API Key / Token 会使用系统加密保存">
          <textarea
            rows={3}
            value={Object.entries(editing.env)
              .map(([key, value]) => `${key}=${value}`)
              .join('\n')}
            spellCheck={false}
            placeholder={'NODE_OPTIONS=--max-old-space-size=4096'}
            onChange={(event) => {
              const env: Record<string, string> = {}
              for (const line of event.target.value.split('\n')) {
                const index = line.indexOf('=')
                if (index > 0) env[line.slice(0, index).trim()] = line.slice(index + 1)
              }
              setEditing({ ...editing, env })
            }}
          />
        </Field>
        <Field label="工作目录" hint="留空则使用 Windows 桌面文件夹">
          <input
            value={editing.cwd ?? ''}
            spellCheck={false}
            placeholder="C:\\Users\\你的用户名\\Desktop"
            onChange={(event) => setEditing({ ...editing, cwd: event.target.value })}
          />
        </Field>
        <Toggle
          checked={editing.enabled}
          label="启用此服务器"
          hint="保存后立即连接并发现工具"
          onChange={(enabled) => setEditing({ ...editing, enabled })}
        />
        {notice ? <Notice kind={notice.kind}>{notice.text}</Notice> : null}
        <div className="form-actions">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
            保存
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>
            取消
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="settings-body mcp-list">
      <div className="mcp-head">
        <div>
          <strong>MCP 服务器</strong>
          <span className="mcp-sub">为 AI 提供电脑操作与网络搜索工具（stdio）</span>
        </div>
        <div className="mcp-head-actions">
          <button type="button" className="mini" onClick={onOpenDataDir}>
            打开数据目录
          </button>
          <button type="button" className="btn btn-primary tiny" onClick={startNew}>
            添加服务器
          </button>
        </div>
      </div>
      {notice ? <Notice kind={notice.kind}>{notice.text}</Notice> : null}
      <div className="mcp-presets">
        <div className="mcp-presets-head">
          <strong>推荐 · 网络搜索</strong>
          <span>第三方开源 MCP，在本机通过 npx 运行</span>
        </div>
        <div className="mcp-preset-grid">
          {MCP_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="mcp-preset"
              disabled={busy}
              onClick={() => void addPreset(preset)}
            >
              <span className="mcp-preset-name">{preset.name}</span>
              <span className="mcp-preset-desc">{preset.description}</span>
              <span className={`mcp-preset-badge ${preset.requiresKey ? 'key' : 'free'}`}>
                {preset.requiresKey ? '需要 Key' : '无需 Key'}
              </span>
            </button>
          ))}
        </div>
        <p className="mcp-presets-foot">
          无需 Key 的服务开箱可用。需要 Key 的服务添加后会自动打开编辑，请在环境变量中填写对应
          Key；保存时会使用系统加密。
        </p>
      </div>
      {statuses.length === 0 ? (
        <div className="mcp-empty">还没有配置 MCP 服务器。</div>
      ) : null}
      {statuses.map((status) => (
        <div key={status.id} className={`mcp-card state-${status.state}`}>
          <div className="mcp-card-head">
            <span className="mcp-state-dot" />
            <span className="mcp-name">{status.name}</span>
            <span className={`mcp-chip ${status.state}`}>{STATE_LABELS[status.state] ?? status.state}</span>
            <span className="mcp-tools">{status.toolCount} 个工具</span>
            <div className="mcp-actions">
              <button
                type="button"
                className="mini"
                disabled={busy || status.state === 'disabled'}
                onClick={() => void restart(status.id)}
              >
                重启
              </button>
              <button type="button" className="mini" disabled={busy} onClick={() => void startEdit(status)}>
                编辑
              </button>
              {deletingId === status.id ? (
                <>
                  <button type="button" className="mini danger" onClick={() => void remove(status.id)}>
                    确认删除
                  </button>
                  <button type="button" className="mini" onClick={() => setDeletingId(null)}>
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="mini danger"
                  disabled={busy}
                  onClick={() => setDeletingId(status.id)}
                >
                  删除
                </button>
              )}
            </div>
          </div>
          {status.error ? <div className="mcp-error">{status.error}</div> : null}
          {status.tools.length > 0 ? (
            <details className="mcp-details">
              <summary>已发现工具</summary>
              <div className="mcp-tool-names">
                {status.tools.map((tool) => (
                  <code key={tool.namespacedName}>{tool.name}</code>
                ))}
              </div>
            </details>
          ) : null}
          {status.logs.length > 0 ? (
            <details className="mcp-details">
              <summary>日志</summary>
              <pre className="mcp-logs">{status.logs.join('\n')}</pre>
            </details>
          ) : null}
        </div>
      ))}
    </div>
  )
}
