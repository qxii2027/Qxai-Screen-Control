import { useCallback, useEffect, useState } from 'react'
import type { ToolFlow } from '@shared/types'
import { CloseIcon, PencilIcon, RefreshIcon, TrashIcon } from './icons'
import { useI18n } from '../i18n'

interface ToolsPanelProps {
  onClose: () => void
}

function formatDate(value: number): string {
  try {
    return new Date(value).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  } catch {
    return ''
  }
}

function SimpleIcon(): React.JSX.Element {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3.5" y="5" width="17" height="14" rx="2.6" stroke="currentColor" strokeWidth="1.7" />
      <path d="M7 9h.01M10 9h.01M13 9h.01M16 9h.01M7 12.5h.01M10 12.5h.01M13 12.5h.01M16 12.5h.01" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M7.5 16h9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  )
}

function UniversalIcon(): React.JSX.Element {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="4" width="7" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="14" y="9" width="7" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
      <rect x="3" y="16" width="7" height="5" rx="1.2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10 6.5h2.5a1.5 1.5 0 0 1 1.5 1.5v2M10 18.5h2.5a1.5 1.5 0 0 0 1.5-1.5v-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

type ToolKind = 'simple' | 'universal'
type PanelView = 'home' | ToolKind

const TOOL_INFO: Record<
  ToolKind,
  {
    title: string
    subtitle: string
    description: string
    icon: React.JSX.Element
    recommended?: boolean
  }
> = {
  simple: {
    title: '简易操作流',
    subtitle: '按 Alt 点击屏幕添加节点',
    description:
      '在屏幕上按 Alt 点击创建节点，按顺序执行点击或用 AI 填写内容；适合固定的输入框操作。',
    icon: <SimpleIcon />
  },
  universal: {
    title: '全能操作流',
    subtitle: '连线节点 · 按键 / 输入 / 鼠标 / AI 工具',
    description:
      'ComfyUI 式连线工作流：按键、输入文字、左/右键点击与拖动、让 AI 使用指定工具；按 Alt 切换编辑与正常操作。',
    icon: <UniversalIcon />,
    recommended: true
  }
}

const TOOL_ORDER: ToolKind[] = ['universal', 'simple']

/** Tools selection page with second-level saved-flow lists. */
export function ToolsPanel({ onClose }: ToolsPanelProps): React.JSX.Element {
  const { t } = useI18n()
  const [flows, setFlows] = useState<ToolFlow[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<PanelView>('home')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    try {
      setFlows(await window.qxai.tools.flows())
    } catch {
      setFlows([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh, view])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      if (view !== 'home') {
        setView('home')
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [onClose, view])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2800)
    return () => window.clearTimeout(timer)
  }, [notice])

  const counts = {
    simple: flows.filter((flow) => (flow.kind ?? 'simple') === 'simple').length,
    universal: flows.filter((flow) => flow.kind === 'universal').length
  }

  const visibleFlows = flows.filter(
    (flow) =>
      ((flow.kind ?? 'simple') === 'simple' && view === 'simple') ||
      (flow.kind === 'universal' && view === 'universal')
  )

  const openTool = async (kind: ToolKind, mode: 'edit' | 'use', flowId?: string): Promise<void> => {
    const opened =
      kind === 'simple'
        ? await window.qxai.tools.open(flowId, mode)
        : await window.qxai.flow.open(flowId, mode)
    if (opened) {
      onClose()
    } else {
      setNotice(t('工具界面已经打开了'))
    }
  }

  const remove = async (flow: ToolFlow): Promise<void> => {
    if (deleting !== flow.id) {
      setDeleting(flow.id)
      return
    }
    await window.qxai.tools.deleteFlow(flow.id)
    setDeleting(null)
    await refresh()
  }

  return (
    <div
      className="tools-panel-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="tools-panel" role="dialog" aria-label={t('操作流')}>
        <div className="tools-panel-head">
          <div className="tools-panel-title-row">
            {view !== 'home' ? (
              <button
                type="button"
                className="tools-back"
                title={t('返回')}
                onClick={() => setView('home')}
              >
                ←
              </button>
            ) : null}
            <div>
              <h2>{view === 'home' ? t('操作流') : t(TOOL_INFO[view].title)}</h2>
              <span>
                {view === 'home'
                  ? t('选择一种操作流，或打开已保存的流程')
                  : t(TOOL_INFO[view].subtitle)}
              </span>
            </div>
          </div>
          <button type="button" className="icon-button" title={t('关闭')} onClick={onClose}>
            <CloseIcon width={17} height={17} />
          </button>
        </div>

        {view === 'home' ? (
          <div className="tools-panel-body">
            <div className="tools-tool-grid">
              {TOOL_ORDER.map((kind) => {
                const info = TOOL_INFO[kind]
                return (
                  <button
                    key={kind}
                    type="button"
                    className={`tools-tool-card tools-tool-card-button ${info.recommended ? 'is-recommended' : ''}`}
                    onClick={() => setView(kind)}
                  >
                    <div className="tools-tool-icon">{info.icon}</div>
                    <div className="tools-tool-info">
                      <div className="tools-tool-title-row">
                        <strong>{t(info.title)}</strong>
                        {info.recommended ? (
                          <span className="tools-tool-badge">{t('推荐')}</span>
                        ) : null}
                      </div>
                      <span>{t(info.description)}</span>
                      <small>{t('{n} 个已保存操作流', { n: counts[kind] })}</small>
                    </div>
                  </button>
                )
              })}
            </div>
            <div className="tools-panel-foot">
              {t('选择工具后可以新建 / 查看内容；已保存的操作流在下一级菜单里管理。')}
            </div>
          </div>
        ) : (
          <div className="tools-panel-body">
            <div className="tools-detail-actions">
              <button
                type="button"
                className="btn btn-primary tiny"
                onClick={() => void openTool(view, 'edit')}
              >
                {t('新建{n}', { n: t(TOOL_INFO[view].title) })}
              </button>
              <button
                type="button"
                className="icon-button small"
                title={t('刷新')}
                onClick={() => void refresh()}
              >
                <RefreshIcon width={14} height={14} />
              </button>
            </div>

            <div className="tools-saved-head">
              <span>{t('已保存的操作流')}</span>
              <span>{t('{n} 个', { n: visibleFlows.length })}</span>
            </div>

            {loading ? (
              <div className="tools-saved-empty">{t('正在读取…')}</div>
            ) : visibleFlows.length === 0 ? (
              <div className="tools-saved-empty">
                {t(
                  '还没有保存的操作流。新建并在完成时勾选“保存此操作流”即可在这里看到。'
                )}
              </div>
            ) : (
              <div className="tools-saved-list">
                {visibleFlows.map((flow) => (
                  <div className="tools-saved-row" key={flow.id}>
                    <div className="tools-saved-main">
                      <strong>{flow.name}</strong>
                      <span>
                        {flow.kind === 'universal'
                          ? t('{n} 个节点', { n: flow.graph?.nodes.length ?? 0 })
                          : t('{n} 个节点', { n: flow.steps.length })}{' '}
                        · {t('默认重复 {n} 次', { n: flow.repeat || 1 })} ·{' '}
                        {formatDate(flow.updatedAt)}
                      </span>
                    </div>
                    <div className="tools-saved-actions">
                      <button
                        type="button"
                        className="tools-mini-btn primary"
                        onClick={() => void openTool(view, 'use', flow.id)}
                      >
                        {t('使用')}
                      </button>
                      <button
                        type="button"
                        className="tools-mini-btn"
                        onClick={() => void openTool(view, 'edit', flow.id)}
                      >
                        <PencilIcon width={13} height={13} />
                        {t('编辑')}
                      </button>
                      <button
                        type="button"
                        className="tools-mini-btn danger"
                        onBlur={() =>
                          setDeleting((current) => (current === flow.id ? null : current))
                        }
                        onClick={() => void remove(flow)}
                      >
                        <TrashIcon width={13} height={13} />
                        {deleting === flow.id ? t('确认删除') : t('删除')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {notice ? <div className="tools-panel-notice">{t(notice)}</div> : null}
          </div>
        )}
      </div>
    </div>
  )
}
