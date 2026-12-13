import { useRef, useState } from 'react'
import type { ConversationSummary } from '@shared/types'
import { formatRelativeTime } from '@shared/format'
import { PencilIcon, TrashIcon } from './icons'
import { useI18n } from '../i18n'
import { EASE, dur, gsap, springSnappy, useGSAP } from '../lib/motion'

interface ConversationListProps {
  conversations: ConversationSummary[]
  activeId: string | null
  disabled: boolean
  onSelect: (id: string) => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
  onClose: () => void
}

export function ConversationList({
  conversations,
  activeId,
  disabled,
  onSelect,
  onRename,
  onDelete,
  onClose
}: ConversationListProps): React.JSX.Element {
  const { t } = useI18n()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editValue, setEditValue] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      gsap.fromTo(
        popoverRef.current,
        { opacity: 0, y: -8, scale: 0.97 },
        { opacity: 1, y: 0, scale: 1, duration: dur(0.44), ease: springSnappy, force3D: true }
      )
      gsap.fromTo(
        '.conv-item',
        { opacity: 0, x: -6 },
        { opacity: 1, x: 0, duration: dur(0.3), stagger: 0.03, ease: EASE.soft }
      )
    },
    { scope: popoverRef }
  )

  const startEdit = (item: ConversationSummary): void => {
    setEditingId(item.id)
    setEditValue(item.title)
  }

  const commitEdit = (): void => {
    if (editingId && editValue.trim()) onRename(editingId, editValue.trim())
    setEditingId(null)
  }

  return (
    <>
      <div className="conv-backdrop" onClick={onClose} />
      <div className="conv-popover" ref={popoverRef}>
        <div className="conv-head">
          <span>{t('历史会话')}</span>
          <span className="conv-count">{conversations.length}</span>
        </div>
        <div className="conv-list">
          {conversations.length === 0 ? <div className="conv-empty">{t('还没有会话')}</div> : null}
          {conversations.map((item) => {
            const isActive = item.id === activeId
            const blocked = disabled && !isActive
            return (
              <div key={item.id} className={`conv-item ${isActive ? 'active' : ''}`}>
                {editingId === item.id ? (
                  <input
                    className="conv-rename"
                    value={editValue}
                    autoFocus
                    onChange={(event) => setEditValue(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') commitEdit()
                      if (event.key === 'Escape') setEditingId(null)
                    }}
                    onBlur={commitEdit}
                  />
                ) : (
                  <button
                    type="button"
                    className="conv-main"
                    disabled={blocked}
                    title={blocked ? t('任务执行中，暂不能切换会话') : item.title}
                    onClick={() => onSelect(item.id)}
                  >
                    <span className="conv-title">{item.title}</span>
                    <span className="conv-meta">
                      {t(formatRelativeTime(item.updatedAt))} ·{' '}
                      {t('{n} 条', { n: item.messageCount })}
                    </span>
                  </button>
                )}
                {deletingId === item.id ? (
                  <div className="conv-confirm">
                    <span>{t('删除？')}</span>
                    <button type="button" className="mini danger" onClick={() => onDelete(item.id)}>
                      {t('删除')}
                    </button>
                    <button type="button" className="mini" onClick={() => setDeletingId(null)}>
                      {t('取消')}
                    </button>
                  </div>
                ) : (
                  <div className="conv-actions">
                    <button type="button" className="mini" title={t('重命名')} onClick={() => startEdit(item)}>
                      <PencilIcon width={13} height={13} />
                    </button>
                    <button
                      type="button"
                      className="mini danger"
                      title={t('删除')}
                      disabled={isActive && disabled}
                      onClick={() => setDeletingId(item.id)}
                    >
                      <TrashIcon width={13} height={13} />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}
