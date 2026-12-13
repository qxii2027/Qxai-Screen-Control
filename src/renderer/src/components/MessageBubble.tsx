import { memo, useRef, useState } from 'react'
import type { ChatMessage } from '@shared/types'
import { Markdown } from './Markdown'
import { CheckIcon, CopyIcon } from './icons'
import { ToolCallCard } from './ToolCallCard'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { dur, gsap, springSnappy, useGSAP } from '../lib/motion'
import { useI18n } from '../i18n'
import secretaryAvatar from '../assets/secretary-avatar.png'

interface MessageBubbleProps {
  message: ChatMessage
  streaming: boolean
  onQuote?: (role: 'user' | 'assistant', text: string) => void
}

export const MessageBubble = memo(function MessageBubble({
  message,
  streaming,
  onQuote
}: MessageBubbleProps): React.JSX.Element {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; selection: string } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      gsap.fromTo(
        ref.current,
        { opacity: 0, y: 12, scale: 0.992 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: dur(0.46),
          ease: springSnappy,
          force3D: true,
          clearProps: 'transform'
        }
      )
    },
    { scope: ref }
  )

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard access can fail; ignore silently.
    }
  }

  const quoteText = (): string => {
    const parts: string[] = []
    if (message.content.trim()) parts.push(message.content.trim())
    if (message.role === 'user') {
      if (message.images?.length) {
        parts.push(t('[图片 × {n}]', { n: message.images.length }))
      }
      if (message.files?.length) {
        parts.push(
          t('[附件：{names}]', {
            names: message.files.map((file) => file.name).join(t('、'))
          })
        )
      }
    }
    return parts.join('\n')
  }

  const openMenu = (event: React.MouseEvent<HTMLElement>): void => {
    if (!onQuote) return
    event.preventDefault()
    const selection = window.getSelection()
    const selected =
      selection &&
      !selection.isCollapsed &&
      selection.anchorNode &&
      ref.current?.contains(selection.anchorNode)
        ? selection.toString().trim()
        : ''
    if (!selected && !quoteText()) return
    setMenu({ x: event.clientX, y: event.clientY, selection: selected })
  }

  const role: 'user' | 'assistant' = message.role === 'user' ? 'user' : 'assistant'
  const menuItems: ContextMenuItem[] = menu
    ? [
        ...(menu.selection
          ? [
              {
                label: t('引用选中内容'),
                hint: t('引用'),
                onSelect: () => onQuote?.(role, menu.selection)
              }
            ]
          : []),
        {
          label: t('引用整条消息'),
          onSelect: () => {
            const body = quoteText()
            if (body) onQuote?.(role, body)
          }
        },
        { label: t('复制文本'), onSelect: () => void copy() }
      ]
    : []
  const menuNode = menu ? (
    <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />
  ) : null

  if (message.role === 'user') {
    return (
      <div className="message message-user" ref={ref}>
        <div
          className={`user-bubble ${message.images?.length ? 'with-images' : ''}`}
          onContextMenu={openMenu}
        >
          {message.images && message.images.length > 0 ? (
            <div className="user-bubble-images">
              {message.images.map((image, index) => (
                <img
                  key={`${message.id}-image-${index}`}
                  src={`data:${image.mimeType};base64,${image.data}`}
                  alt={t('附件 {n}', { n: index + 1 })}
                />
              ))}
            </div>
          ) : null}
          {message.files && message.files.length > 0 ? (
            <div className="user-bubble-files">
              {message.files.map((file) => (
                <span
                  className={`user-bubble-file ${file.isDirectory ? 'folder' : ''}`}
                  key={file.path}
                  title={file.path}
                >
                  {file.isDirectory ? '📁' : '📄'} {file.name}
                </span>
              ))}
            </div>
          ) : null}
          {message.content ? <div className="user-bubble-text">{message.content}</div> : null}
        </div>
        {menuNode}
      </div>
    )
  }

  const empty = !message.content && !(message.toolCalls && message.toolCalls.length > 0)

  return (
    <div className="message message-assistant" ref={ref}>
      <div className="assistant-avatar" aria-hidden>
        <img className="assistant-portrait" src={secretaryAvatar} alt="" />
        <span />
      </div>
      <div
        className={`assistant-main ${streaming ? 'streaming' : ''}`}
        onContextMenu={openMenu}
      >
        {message.content ? <Markdown content={message.content} /> : null}
        {empty && streaming ? (
          <div className="thinking">
            <span className="thinking-orb" />
            <span className="thinking-text">{t('正在思考')}</span>
            <span className="thinking-dots">
              <i />
              <i />
              <i />
            </span>
          </div>
        ) : null}
        {empty && !streaming ? <div className="assistant-empty">{t('（无内容）')}</div> : null}
        {message.toolCalls && message.toolCalls.length > 0 ? (
          <div className="tool-list">
            {message.toolCalls.map((call) => (
              <ToolCallCard key={call.id} record={call} />
            ))}
          </div>
        ) : null}
        {message.aborted ? <div className="message-note">{t('已中止')}</div> : null}
        {message.error ? (
          <div className="message-note error">{t('出错：{error}', { error: message.error })}</div>
        ) : null}
        {message.content && !streaming ? (
          <div className="message-actions">
            <button type="button" className="icon-button small" title={t('复制')} onClick={copy}>
              {copied ? <CheckIcon width={14} height={14} /> : <CopyIcon width={14} height={14} />}
            </button>
          </div>
        ) : null}
        {menuNode}
      </div>
    </div>
  )
})
