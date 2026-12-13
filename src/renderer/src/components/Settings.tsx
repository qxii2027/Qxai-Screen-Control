import { useEffect, useRef, useState } from 'react'
import type { AppConfig, AppState } from '@shared/types'
import { CloseIcon } from './icons'
import { AgentSettings } from './settings/AgentSettings'
import { ApiSettings } from './settings/ApiSettings'
import { GeneralSettings } from './settings/GeneralSettings'
import { McpSettings } from './settings/McpSettings'
import { useI18n } from '../i18n'
import { EASE, dur, gsap, springSoft, useGSAP } from '../lib/motion'

type Tab = 'api' | 'agent' | 'mcp' | 'general'

const TABS: { id: Tab; label: string }[] = [
  { id: 'api', label: 'API' },
  { id: 'agent', label: 'Agent' },
  { id: 'mcp', label: '电脑操作' },
  { id: 'general', label: '通用' }
]

interface SettingsProps {
  config: AppConfig
  appState: AppState | null
  onClose: () => void
  onSaved: (config: AppConfig) => void
  onAppState: (state: AppState) => void
}

export function Settings({
  config,
  appState,
  onClose,
  onSaved,
  onAppState
}: SettingsProps): React.JSX.Element {
  const { t } = useI18n()
  const [tab, setTab] = useState<Tab>('api')
  const overlayRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const indicatorRef = useRef<HTMLDivElement>(null)
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({
    api: null,
    agent: null,
    mcp: null,
    general: null
  })
  const closing = useRef(false)

  const requestClose = (): void => {
    if (closing.current) return
    closing.current = true
    gsap.to(panelRef.current, {
      opacity: 0,
      y: 12,
      scale: 0.985,
      duration: dur(0.18),
      ease: EASE.in
    })
    gsap.to(overlayRef.current, {
      opacity: 0,
      duration: dur(0.2),
      ease: EASE.in,
      onComplete: onClose
    })
  }

  useGSAP(
    () => {
      const timeline = gsap.timeline()
      timeline
        .fromTo(
          overlayRef.current,
          { opacity: 0 },
          { opacity: 1, duration: dur(0.22), ease: EASE.soft }
        )
        .fromTo(
          panelRef.current,
          { opacity: 0, y: 20, scale: 0.962 },
          { opacity: 1, y: 0, scale: 1, duration: dur(0.62), ease: springSoft, force3D: true },
          0
        )
        .fromTo(
          '.settings-tab',
          { opacity: 0, y: 6 },
          { opacity: 1, y: 0, duration: dur(0.3), stagger: 0.045, ease: EASE.soft },
          0.1
        )
    },
    { scope: overlayRef }
  )

  useGSAP(
    () => {
      const element = tabRefs.current[tab]
      const indicator = indicatorRef.current
      if (!element || !indicator) return
      gsap.to(indicator, {
        x: element.offsetLeft,
        width: element.offsetWidth,
        duration: dur(0.46),
        ease: springSoft
      })
    },
    { dependencies: [tab] }
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      requestClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div
      className="settings-overlay"
      ref={overlayRef}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose()
      }}
    >
      <div className="settings-panel" role="dialog" aria-label={t('设置')} ref={panelRef}>
        <div className="settings-head">
          <div>
            <h2>{t('设置')}</h2>
            <span>{t('模型接口与电脑操作能力')}</span>
          </div>
          <button type="button" className="icon-button" title={t('关闭')} onClick={requestClose}>
            <CloseIcon width={17} height={17} />
          </button>
        </div>
        <div className="settings-tabs">
          <div className="settings-tab-indicator" ref={indicatorRef} />
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              ref={(element) => {
                tabRefs.current[item.id] = element
              }}
              className={`settings-tab ${tab === item.id ? 'active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
        <div className="settings-content">
          {tab === 'api' ? <ApiSettings config={config} onSaved={onSaved} /> : null}
          {tab === 'agent' ? (
            <AgentSettings config={config} onSaved={onSaved} />
          ) : null}
          {tab === 'mcp' ? (
            <McpSettings onOpenDataDir={() => void window.qxai.app.openDataDir()} />
          ) : null}
          {tab === 'general' ? (
            <GeneralSettings
              config={config}
              appState={appState}
              onSaved={onSaved}
              onAppState={onAppState}
              onOpenDataDir={() => void window.qxai.app.openDataDir()}
            />
          ) : null}
        </div>
      </div>
    </div>
  )
}
