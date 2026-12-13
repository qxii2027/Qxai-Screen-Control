import {
  ChevronDownIcon,
  FlowIcon,
  HistoryIcon,
  PinIcon,
  PlusIcon,
  SettingsIcon
} from './icons'
import { useI18n } from '../i18n'
import secretaryAvatar from '../assets/secretary-avatar.png'

interface HeaderProps {
  modelName: string
  running: boolean
  awaitingApproval: boolean
  historyOpen: boolean
  pinned: boolean
  onNew: () => void
  onToggleHistory: () => void
  onOpenFlows: () => void
  onOpenSettings: () => void
  onTogglePin: () => void
  onHide: () => void
}

export function Header({
  modelName,
  running,
  awaitingApproval,
  historyOpen,
  pinned,
  onNew,
  onToggleHistory,
  onOpenFlows,
  onOpenSettings,
  onTogglePin,
  onHide
}: HeaderProps): React.JSX.Element {
  const { t } = useI18n()
  const state = awaitingApproval ? 'awaiting' : running ? 'running' : 'idle'
  const stateLabel = awaitingApproval ? t('等待确认') : running ? t('执行中') : t('待命')

  return (
    <header className="app-header">
      <div className="brand">
        <div className="brand-orb" aria-hidden>
          <img className="brand-portrait" src={secretaryAvatar} alt="" />
          <span />
        </div>
        <div className="brand-text">
          <div className="brand-line">
            <span className="brand-name">QxAI</span>
            <span className={`state-chip ${state}`}>
              {running || awaitingApproval ? (
                <span className="activity" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                <span className="status-dot" />
              )}
              {stateLabel}
            </span>
          </div>
          <span className="brand-model" title={modelName || t('未配置模型')}>
            {modelName || t('未配置模型')}
          </span>
        </div>
      </div>
      <div className="header-actions">
        <button type="button" className="icon-button" title={t('新建会话')} onClick={onNew}>
          <PlusIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className={`icon-button ${historyOpen ? 'active' : ''}`}
          title={t('历史会话')}
          onClick={onToggleHistory}
        >
          <HistoryIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className="flow-entry-button"
          title={t('操作流')}
          onClick={onOpenFlows}
        >
          <FlowIcon width={15} height={15} />
          <span>{t('操作流')}</span>
        </button>
        <button
          type="button"
          className={`icon-button ${pinned ? 'active' : ''}`}
          title={
            pinned
              ? t('取消固定（失焦时自动收起）')
              : t('固定窗口（拖拽文件时不自动收起）')
          }
          onClick={onTogglePin}
        >
          <PinIcon width={17} height={17} />
        </button>
        <button type="button" className="icon-button" title={t('设置')} onClick={onOpenSettings}>
          <SettingsIcon width={17} height={17} />
        </button>
        <span className="header-separator" aria-hidden />
        <button type="button" className="icon-button" title={t('隐藏 (Esc)')} onClick={onHide}>
          <ChevronDownIcon width={17} height={17} />
        </button>
      </div>
    </header>
  )
}
