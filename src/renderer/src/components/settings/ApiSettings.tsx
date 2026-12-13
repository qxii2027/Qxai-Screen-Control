import { useMemo, useState } from 'react'
import type { ApiProfile, AppConfig } from '@shared/types'
import { DEFAULT_SYSTEM_PROMPT } from '@shared/prompts'
import { Field, Notice, errorMessage } from './controls'
import { t as tr, useI18n } from '../../i18n'

interface ApiSettingsProps {
  config: AppConfig
  onSaved: (config: AppConfig) => void
}

function newProfile(): ApiProfile {
  return {
    id: crypto.randomUUID(),
    name: tr('新配置'),
    baseUrl: 'https://api.openai.com/v1',
    model: '',
    apiKey: '',
    temperature: 0.7,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    // 0 = unlimited.
    maxSteps: 0
  }
}

export function ApiSettings({ config, onSaved }: ApiSettingsProps): React.JSX.Element {
  const { t } = useI18n()
  const [profiles, setProfiles] = useState<ApiProfile[]>(() =>
    structuredClone(config.profiles)
  )
  const [activeProfileId, setActiveProfileId] = useState(config.activeProfileId)
  const [selectedId, setSelectedId] = useState(config.activeProfileId)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  const selected = useMemo(
    () => profiles.find((profile) => profile.id === selectedId) ?? profiles[0],
    [profiles, selectedId]
  )

  const update = (patch: Partial<ApiProfile>): void => {
    if (!selected) return
    setProfiles((previous) =>
      previous.map((profile) => (profile.id === selected.id ? { ...profile, ...patch } : profile))
    )
    setTestResult(null)
  }

  const save = async (): Promise<void> => {
    if (!selected) return
    setBusy(true)
    setNotice(null)
    try {
      const saved = await window.qxai.config.save({ profiles, activeProfileId })
      setProfiles(structuredClone(saved.profiles))
      onSaved(saved)
      setNotice({ kind: 'success', text: t('API 配置已保存') })
    } catch (error) {
      setNotice({ kind: 'error', text: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const test = async (): Promise<void> => {
    if (!selected) return
    setBusy(true)
    setTestResult(null)
    try {
      setTestResult(await window.qxai.config.testProfile(selected))
    } catch (error) {
      setTestResult({ ok: false, message: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const addProfile = (): void => {
    const profile = newProfile()
    setProfiles((previous) => [...previous, profile])
    setSelectedId(profile.id)
  }

  const removeProfile = (): void => {
    if (!selected || profiles.length <= 1) return
    const remaining = profiles.filter((profile) => profile.id !== selected.id)
    setProfiles(remaining)
    if (activeProfileId === selected.id) setActiveProfileId(remaining[0].id)
    setSelectedId(remaining[0].id)
  }

  return (
    <div className="settings-body api-layout">
      <aside className="profile-list">
        <div className="profile-list-head">
          <span>{t('配置档')}</span>
          <button type="button" className="mini" onClick={addProfile}>
            {t('+ 新增')}
          </button>
        </div>
        {profiles.map((profile) => (
          <button
            key={profile.id}
            type="button"
            className={`profile-item ${profile.id === selectedId ? 'active' : ''}`}
            onClick={() => setSelectedId(profile.id)}
          >
            <span className="profile-name">{profile.name || t('未命名')}</span>
            <span className="profile-model">{profile.model || t('未设置模型')}</span>
            {profile.id === activeProfileId ? (
              <span className="profile-badge">{t('当前')}</span>
            ) : null}
          </button>
        ))}
        <div className="profile-list-foot">
          <button
            type="button"
            className="mini"
            disabled={!selected || selected.id === activeProfileId}
            onClick={() => selected && setActiveProfileId(selected.id)}
          >
            {t('设为当前')}
          </button>
        </div>
      </aside>

      <div className="profile-form">
        {selected ? (
          <>
            <div className="form-grid">
              <Field label={t('配置名称')}>
                <input
                  value={selected.name}
                  onChange={(event) => update({ name: event.target.value })}
                  placeholder={t('例如：OpenAI、DeepSeek')}
                />
              </Field>
              <Field label={t('模型')}>
                <input
                  value={selected.model}
                  onChange={(event) => update({ model: event.target.value })}
                  placeholder={t('例如 gpt-4o-mini、deepseek-chat')}
                />
              </Field>
              <Field label="Base URL" hint={t('自动补全 /v1 与 /chat/completions')}>
                <input
                  value={selected.baseUrl}
                  onChange={(event) => update({ baseUrl: event.target.value })}
                  placeholder="https://api.openai.com/v1"
                  spellCheck={false}
                />
              </Field>
              <Field label="API Key" hint={t('使用系统 DPAPI 加密保存')}>
                <input
                  type="password"
                  value={selected.apiKey}
                  onChange={(event) => update({ apiKey: event.target.value })}
                  placeholder="sk-..."
                  spellCheck={false}
                />
              </Field>
              <Field label={t('温度')} hint="0 - 2">
                <input
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={selected.temperature}
                  onChange={(event) =>
                    update({ temperature: Number(event.target.value) || 0 })
                  }
                />
              </Field>
              <Field label={t('最大步数')} hint={t('单次任务最多工具循环轮数，0 表示不限制')}>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={selected.maxSteps}
                  onChange={(event) =>
                    update({
                      maxSteps: Math.max(0, Math.floor(Number(event.target.value)) || 0)
                    })
                  }
                />
              </Field>
            </div>
            <Field label={t('系统提示词')}>
              <textarea
                rows={4}
                value={selected.systemPrompt}
                onChange={(event) => update({ systemPrompt: event.target.value })}
              />
            </Field>

            {testResult ? (
              <Notice kind={testResult.ok ? 'success' : 'error'}>{testResult.message}</Notice>
            ) : null}
            {notice ? <Notice kind={notice.kind}>{notice.text}</Notice> : null}

            <div className="form-actions">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
                {t('保存配置')}
              </button>
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={test}>
                {t('测试连接')}
              </button>
              <button
                type="button"
                className="btn btn-danger-ghost"
                disabled={busy || profiles.length <= 1}
                onClick={removeProfile}
              >
                {t('删除此配置')}
              </button>
            </div>
          </>
        ) : (
          <Notice kind="error">{t('没有可用的 API 配置')}</Notice>
        )}
      </div>
    </div>
  )
}
