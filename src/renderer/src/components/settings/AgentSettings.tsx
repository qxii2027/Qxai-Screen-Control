import { useCallback, useEffect, useState } from 'react'
import type { AgentConfig, AgentProvider, AgentStatus, AppConfig } from '@shared/types'
import { Field, Notice, Toggle, errorMessage } from './controls'
import { useI18n } from '../../i18n'

interface AgentSettingsProps {
  config: AppConfig
  onSaved: (config: AppConfig) => void
}

const PROVIDERS: { value: AgentProvider; label: string; hint: string }[] = [
  { value: 'off', label: '关闭', hint: '继续使用上方 API 配置里的 OpenAI 兼容接口' },
  { value: 'opencode', label: 'opencode', hint: '本地启动 opencode serve，使用 opencode 配置的模型' },
  { value: 'claude', label: 'Claude Code CLI', hint: '每条消息调用 claude -p，需要已登录 Claude Code' },
  { value: 'codex', label: 'Codex CLI', hint: '每条消息调用 codex exec，需要已登录 Codex' },
  { value: 'custom', label: '自定义命令', hint: '命令模板里用 {prompt} 或 {promptFile} 传入消息' }
]

export function AgentSettings({ config, onSaved }: AgentSettingsProps): React.JSX.Element {
  const { t, lang } = useI18n()
  const [status, setStatus] = useState<AgentStatus | null>(null)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const agent = config.agent

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await window.qxai.agent.status())
    } catch {
      // Ignore status read failures.
    }
  }, [])

  useEffect(() => {
    void refreshStatus()
    const off = window.qxai.agent.onStatus((next) => setStatus(next))
    const timer = window.setInterval(() => void refreshStatus(), 3000)
    return () => {
      off()
      window.clearInterval(timer)
    }
  }, [refreshStatus])

  const update = async (patch: Partial<AgentConfig>): Promise<void> => {
    setNotice(null)
    try {
      const saved = await window.qxai.config.save({ agent: { ...agent, ...patch } })
      onSaved(saved)
      void refreshStatus()
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    }
  }

  const restart = async (): Promise<void> => {
    setBusy(true)
    setNotice(null)
    try {
      const next = await window.qxai.agent.restart()
      setStatus(next)
      setNotice({
        kind: next?.state === 'ready' ? 'success' : 'error',
        text: next?.state === 'ready' ? t('Agent 已启动') : next?.detail ?? t('启动失败')
      })
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const preparePlugin = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.qxai.agent.preparePlugin()
      if (!result?.ready) {
        setNotice({ kind: 'error', text: t('请先选择 opencode 并保存') })
        return
      }
      setNotice({ kind: 'success', text: t('插件已生成，可复制下面的安装命令') })
      await refreshStatus()
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const copy = async (text: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setNotice({ kind: 'success', text: t('已复制') })
    } catch {
      setNotice({ kind: 'error', text: t('复制失败，请手动选择命令') })
    }
  }

  const provider = PROVIDERS.find((item) => item.value === agent.provider) ?? PROVIDERS[0]

  return (
    <div className="settings-body agent-settings">
      <div className="general-block">
        <div className="general-block-title">{t('外部 Agent 模型')}</div>
        <p className="agent-intro">
          {t('让 QxAI 的对话直接使用其他 Agent 软件里的模型。启用后，上方 API 配置不再参与对话；QxAI 只负责界面和把消息转发给 Agent。')}
        </p>
        <Field label={t('提供方')} hint={t(provider.hint)}>
          <select
            value={agent.provider}
            onChange={(event) => void update({ provider: event.target.value as AgentProvider })}
          >
            {PROVIDERS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.value === 'off' && lang === 'en' ? 'Off' : t(item.label)}
              </option>
            ))}
          </select>
        </Field>

        {agent.provider === 'opencode' ? (
          <>
            <Toggle
              checked={agent.autoStart}
              label={t('随 QxAI 自动启动 opencode')}
              hint={t('自动在后台运行 opencode serve；启动失败时下方会显示原因')}
              onChange={(value) => void update({ autoStart: value })}
            />
            <Field
              label={t('模型（可选）')}
              hint={t('provider/model，例如 opencode/glm-5.3-flash-free；留空使用 opencode 默认模型')}
            >
              <input
                value={agent.model}
                placeholder="opencode/glm-5.3-flash-free"
                onChange={(event) => void update({ model: event.target.value })}
              />
            </Field>
            <Toggle
              checked={agent.exposeTools}
              label={t('向 Agent 提供 QxAI 工具')}
              hint={t('通过插件把截图、桌面观察等只读工具以 qxai_ 前缀提供给 opencode')}
              onChange={(value) => void update({ exposeTools: value })}
            />
          </>
        ) : null}

        {agent.provider === 'custom' ? (
          <Field
            label={t('命令模板')}
            hint={t('例如：my-agent --prompt {prompt}；也可以用 {promptFile} 传入临时文件路径')}
          >
            <textarea
              rows={3}
              value={agent.customCommand}
              placeholder="my-agent --prompt {prompt}"
              onChange={(event) => void update({ customCommand: event.target.value })}
            />
          </Field>
        ) : null}

        {agent.provider !== 'off' ? (
          <>
            <Field
              label={t('工作目录（可选）')}
              hint={t('Agent 启动时的工作目录；留空使用 Windows 桌面文件夹')}
            >
              <input
                value={agent.cwd}
                placeholder="D:\\Projects"
                onChange={(event) => void update({ cwd: event.target.value })}
              />
            </Field>

            <div className="agent-status-card">
              <div className="agent-status-head">
                <span className={`agent-status-dot ${status?.state ?? 'off'}`} />
                <strong>
                  {status?.state === 'ready'
                    ? t('已就绪')
                    : status?.state === 'starting'
                      ? t('正在启动…')
                      : status?.state === 'error'
                        ? t('启动失败')
                        : t('未启动')}
                </strong>
                {status?.version ? <span className="agent-version">v{status.version}</span> : null}
                <button
                  type="button"
                  className="btn-ghost agent-restart"
                  disabled={busy}
                  onClick={() => void restart()}
                >
                  {t('重启')}
                </button>
              </div>
              <div className="agent-status-detail">
                {status?.detail ?? t('尚未读取状态')}
              </div>
              {status?.logs && status.logs.length > 0 ? (
                <details className="agent-logs">
                  <summary>{t('日志')}</summary>
                  <pre>{status.logs.slice(-30).join('\n')}</pre>
                </details>
              ) : null}
            </div>
          </>
        ) : null}

        {notice ? <Notice kind={notice.kind}>{notice.text}</Notice> : null}
      </div>

      {agent.provider === 'opencode' ? (
        <div className="general-block">
          <div className="general-block-title">{t('QxAI 工具（MCP 自动注册 / 可选插件）')}</div>
          <p className="agent-intro">
            {t('opencode 启动后，QxAI 会自动通过 MCP 把截图、桌面观察工具注册为名为')}
            <code>qxai</code>
            {t('的工具服务器，工具名统一带')} <code>qxai_</code>
            {t('前缀。Agent 只会调用明确带前缀的工具，不会把 QxAI 工具名误认为它自己的内置工具。下面的插件是备用方式（自动注册不可用时才需要安装）。')}
          </p>
          <div className="agent-command-row">
            <button
              type="button"
              className="btn-primary"
              disabled={busy}
              onClick={() => void preparePlugin()}
            >
              {t('生成备用插件')}
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={!status?.pluginCommand}
              onClick={() => status?.pluginCommand && void copy(status.pluginCommand)}
            >
              {t('复制安装命令')}
            </button>
          </div>
          <div className="agent-command">
            {status?.pluginCommand ||
              t('选择 opencode 并保存后，这里会生成动态路径的安装命令')}
          </div>
          <p className="agent-hint">
            {t('通常不需要安装插件：QxAI 会自动注册 MCP 工具。若你确实需要手动插件，把上面的命令发给 opencode（或在终端运行）即可；命令中的路径由 QxAI 在当前电脑上动态生成，二次分发后不会指向开发者的目录。QxAI 只暴露自动执行的只读工具，不暴露点击、输入等需要逐次确认的电脑控制工具。')}
          </p>
        </div>
      ) : null}
    </div>
  )
}
