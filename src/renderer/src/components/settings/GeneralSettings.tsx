import { useState } from 'react'
import type { AppConfig, AppState, UiPreset } from '@shared/types'
import { Field, Notice, Toggle, errorMessage } from './controls'
import { useI18n } from '../../i18n'
import secretaryAvatar from '../../assets/secretary-avatar.png'

interface GeneralSettingsProps {
  config: AppConfig
  appState: AppState | null
  onSaved: (config: AppConfig) => void
  onAppState: (state: AppState) => void
  onOpenDataDir: () => void
}

export function GeneralSettings({
  config,
  appState,
  onSaved,
  onAppState,
  onOpenDataDir
}: GeneralSettingsProps): React.JSX.Element {
  const { t, lang, setLanguage } = useI18n()
  const [hotkey, setHotkey] = useState(config.hotkey)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  const applyHotkey = async (): Promise<void> => {
    setBusy(true)
    setNotice(null)
    try {
      const saved = await window.qxai.config.save({ hotkey: hotkey.trim() })
      onSaved(saved)
      setHotkey(saved.hotkey)
      onAppState(await window.qxai.app.state())
      setNotice({ kind: 'success', text: t('热键已更新为 {key}', { key: saved.hotkey }) })
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
      setHotkey(config.hotkey)
    } finally {
      setBusy(false)
    }
  }

  const toggleHideOnBlur = async (value: boolean): Promise<void> => {
    try {
      const saved = await window.qxai.config.save({ hideOnBlur: value })
      onSaved(saved)
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    }
  }

  const toggleAutoStart = async (value: boolean): Promise<void> => {
    try {
      const state = await window.qxai.app.setAutoStart(value)
      onAppState(state)
      onSaved(await window.qxai.config.get())
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    }
  }

  const applyPreset = async (preset: UiPreset): Promise<void> => {
    setBusy(true)
    setNotice(null)
    try {
      const saved = await window.qxai.config.save({ uiPreset: preset })
      onSaved(saved)
      const labels: Record<UiPreset, string> = {
        secretary: t('秘书'),
        minimal: t('简约'),
        glass: t('深空'),
        brutal: t('粗犷')
      }
      setNotice({
        kind: 'success',
        text: t('已切换到{name}主题', { name: labels[preset] })
      })
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const toggleDesktopContext = async (value: boolean): Promise<void> => {
    try {
      const saved = await window.qxai.config.save({ desktopContext: value })
      onSaved(saved)
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    }
  }

  const toggleFileSandbox = async (value: boolean): Promise<void> => {
    try {
      const saved = await window.qxai.config.save({ fileSandbox: value })
      onSaved(saved)
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    }
  }

  return (
    <div className="settings-body general-settings">
      <div className="general-block">
        <div className="general-block-title">{t('语言 / Language')}</div>
        <div className="language-switch" role="group" aria-label={t('语言')}>
          <button
            type="button"
            className={lang === 'zh' ? 'active' : ''}
            aria-pressed={lang === 'zh'}
            onClick={() => void setLanguage('zh')}
          >
            中文
          </button>
          <button
            type="button"
            className={lang === 'en' ? 'active' : ''}
            aria-pressed={lang === 'en'}
            onClick={() => void setLanguage('en')}
          >
            English
          </button>
        </div>
        <p className="general-hint">{t('切换后界面会立即更新')}</p>
      </div>

      <div className="general-block">
        <div className="general-block-title">{t('外观')}</div>
        <div className="preset-grid">
          <button
            type="button"
            className={`preset-card ${config.uiPreset === 'secretary' ? 'active' : ''}`}
            disabled={busy}
            onClick={() => void applyPreset('secretary')}
          >
            <span className="preset-thumb">
              <img src={secretaryAvatar} alt="" />
            </span>
            <span className="preset-copy">
              <strong>{t('秘书')}</strong>
              <small>{t('奶油白 · 焦糖 · 青绿')}</small>
            </span>
            <span className="preset-swatch secretary" aria-hidden />
          </button>
          <button
            type="button"
            className={`preset-card ${config.uiPreset === 'minimal' ? 'active' : ''}`}
            disabled={busy}
            onClick={() => void applyPreset('minimal')}
          >
            <span className="preset-thumb minimal">
              <span className="preset-awa">awa</span>
            </span>
            <span className="preset-copy">
              <strong>{t('简约')}</strong>
              <small>{t('奶油白 · 柔和暖色')}</small>
            </span>
            <span className="preset-swatch minimal" aria-hidden />
          </button>
          <button
            type="button"
            className={`preset-card ${config.uiPreset === 'glass' ? 'active' : ''}`}
            disabled={busy}
            onClick={() => void applyPreset('glass')}
          >
            <span className="preset-thumb glass">
              <i />
            </span>
            <span className="preset-copy">
              <strong>{t('深空')}</strong>
              <small>{t('深黑 · 冰青 · 紫罗兰')}</small>
            </span>
            <span className="preset-swatch glass" aria-hidden />
          </button>
          <button
            type="button"
            className={`preset-card ${config.uiPreset === 'brutal' ? 'active' : ''}`}
            disabled={busy}
            onClick={() => void applyPreset('brutal')}
          >
            <span className="preset-thumb brutal">
              <span className="preset-brutal-mark">Aa</span>
            </span>
            <span className="preset-copy">
              <strong>{t('粗犷')}</strong>
              <small>{t('黑白 · 粗线条 · 硬边')}</small>
            </span>
            <span className="preset-swatch brutal" aria-hidden />
          </button>
        </div>
      </div>

      <div className="general-block">
        <div className="general-block-title">{t('唤起')}</div>
        <Field
          label={t('全局热键')}
          hint={t('Electron 加速键格式，例如 Alt+Q、Alt+Space、Control+Shift+Q')}
        >
          <div className="inline-field">
            <input value={hotkey} onChange={(event) => setHotkey(event.target.value)} spellCheck={false} />
            <button type="button" className="btn btn-ghost tiny" disabled={busy} onClick={applyHotkey}>
              {t('应用')}
            </button>
          </div>
        </Field>
        {appState && !appState.hotkeyRegistered ? (
          <Notice kind="error">
            {t('当前热键注册失败，可能与其他程序冲突，请换一个组合键。')}
          </Notice>
        ) : null}
        <Toggle
          checked={config.hideOnBlur}
          label={t('失焦时自动隐藏')}
          hint={t('点击窗口外的区域即收起，接近 Spotlight 的体验')}
          onChange={(value) => void toggleHideOnBlur(value)}
        />
      </div>

      <div className="general-block">
        <div className="general-block-title">{t('桌面上下文')}</div>
        <Toggle
          checked={config.desktopContext}
          label={t('告诉 AI 你所有虚拟桌面上的窗口')}
          hint={t(
            '每次提问时附带所有虚拟桌面的窗口标题与资源管理器路径；AI 还可调用截图工具直接查看当前屏幕或指定窗口。请使用支持图片输入的模型'
          )}
          onChange={(value) => void toggleDesktopContext(value)}
        />
        <div className="inline-field">
          <span className="muted-text">
            {t(
              '电脑操作工具的工作目录默认是你的 Windows 桌面文件夹；文件操作会优先在那里进行。'
            )}
          </span>
        </div>
      </div>

      <div className="general-block">
        <div className="general-block-title">{t('文件沙箱')}</div>
        <Toggle
          checked={config.fileSandbox}
          label={t('允许 AI 使用文件沙箱')}
          hint={t(
            '需要反复修改或试验的文件，AI 会先复制到数据目录的 sandbox 文件夹再处理，原文件不会被弄乱；大文件、网络盘或需要就地生效的文件仍会直接处理。关闭后 AI 只能在原位置操作。'
          )}
          onChange={(value) => void toggleFileSandbox(value)}
        />
      </div>

      <div className="general-block">
        <div className="general-block-title">{t('启动与数据')}</div>
        <Toggle
          checked={config.autoStart}
          label={t('开机自启')}
          hint={t('打包安装后生效，登录 Windows 时自动运行 QxAI')}
          onChange={(value) => void toggleAutoStart(value)}
        />
        <div className="inline-field">
          <button type="button" className="btn btn-ghost tiny" onClick={onOpenDataDir}>
            {t('打开数据目录')}
          </button>
          <span className="muted-text">{t('配置文件、会话记录与 API Key（加密）')}</span>
        </div>
      </div>

      <div className="general-block">
        <div className="general-block-title">{t('关于')}</div>
        <div className="about-row">
          <span>{t('版本')}</span>
          <span>{appState?.version ?? '0.1.0'}</span>
        </div>
        <div className="about-row">
          <span>{t('密钥加密')}</span>
          <span className={appState?.encryptionAvailable ? 'ok-text' : 'warn-text'}>
            {appState?.encryptionAvailable
              ? t('已启用系统加密')
              : t('不可用，API Key 将以明文保存')}
          </span>
        </div>
        <div className="about-row">
          <span>{t('电脑操作')}</span>
          <span>{t('通过 MCP 服务器提供，默认使用 desktop-commander')}</span>
        </div>
      </div>

      {notice ? <Notice kind={notice.kind}>{notice.text}</Notice> : null}
    </div>
  )
}
