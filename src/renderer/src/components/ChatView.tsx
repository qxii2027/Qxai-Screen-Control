import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ApprovalDecision,
  ApprovalRequest,
  ChatMode,
  Conversation,
  FileAttachment,
  ThinkingLevel,
  ToolImage
} from '@shared/types'
import { ApprovalCard } from './ApprovalCard'
import { Composer } from './Composer'
import { MessageBubble } from './MessageBubble'
import { AlertIcon, FlowIcon } from './icons'
import { useI18n } from '../i18n'
import { EASE, dur, gsap, springSoft, useGSAP } from '../lib/motion'
import secretaryRoom from '../assets/secretary-room-light.png'
import secretaryHero from '../assets/secretary-hero-light.png'

interface ChatViewProps {
  conversation: Conversation | null
  running: boolean
  pendingApprovals: ApprovalRequest[]
  error: string | null
  focusNonce: number
  hasApiConfig: boolean
  chatMode: ChatMode
  thinkingLevel: ThinkingLevel
  onSend: (text: string, images?: ToolImage[], files?: FileAttachment[]) => void
  onStop: () => void
  onRespond: (id: string, decision: ApprovalDecision) => void
  onOpenSettings: () => void
  onOpenFlows: () => void
  onNewFlow: (kind: 'simple' | 'universal') => void
  onDismissError: () => void
}


export function ChatView({
  conversation,
  running,
  pendingApprovals,
  error,
  focusNonce,
  hasApiConfig,
  chatMode,
  thinkingLevel,
  onSend,
  onStop,
  onRespond,
  onOpenSettings,
  onOpenFlows,
  onNewFlow,
  onDismissError
}: ChatViewProps): React.JSX.Element {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const welcomeRef = useRef<HTMLDivElement | null>(null)
  const nearBottom = useRef(true)
  const scrollFrame = useRef<number | null>(null)
  const [quote, setQuote] = useState<{
    role: 'user' | 'assistant'
    text: string
    id: number
  } | null>(null)

  const quoteMessage = useCallback((role: 'user' | 'assistant', text: string): void => {
    setQuote({ role, text, id: Date.now() + Math.random() })
  }, [])

  const messages = conversation?.messages ?? []
  const lastMessage = messages[messages.length - 1]
  const streamingId =
    running && pendingApprovals.length === 0 && lastMessage?.role === 'assistant'
      ? lastMessage.id
      : null

  useEffect(() => {
    if (!nearBottom.current) return
    if (scrollFrame.current !== null) return
    scrollFrame.current = window.requestAnimationFrame(() => {
      scrollFrame.current = null
      const element = scrollRef.current
      if (element) element.scrollTop = element.scrollHeight
    })
  }, [messages, pendingApprovals, running])

  useEffect(() => {
    return () => {
      if (scrollFrame.current !== null) {
        window.cancelAnimationFrame(scrollFrame.current)
        scrollFrame.current = null
      }
    }
  }, [])

  const handleScroll = (): void => {
    const element = scrollRef.current
    if (!element) return
    nearBottom.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 96
  }

  useGSAP(
    () => {
      if (!welcomeRef.current) return
      const timeline = gsap.timeline()
      timeline
        .fromTo(
          '.welcome-room',
          { opacity: 0, scale: 1.04 },
          { opacity: 0.35, scale: 1, duration: dur(1.1), ease: EASE.soft },
          0
        )
        .fromTo(
          '.welcome-hero',
          { opacity: 0, x: 26, scale: 1.03 },
          {
            opacity: 0.99,
            x: 0,
            scale: 1,
            duration: dur(1),
            ease: springSoft,
            force3D: true
          },
          0.08
        )
        .fromTo(
          '.welcome-mark',
          { opacity: 0, scale: 0.86, y: 10 },
          { opacity: 1, scale: 1, y: 0, duration: dur(0.7), ease: 'expo.out' },
          '-=0.85'
        )
        .fromTo(
          '.welcome-title',
          { opacity: 0, y: 14 },
          { opacity: 1, y: 0, duration: dur(0.45), ease: EASE.out },
          '-=0.48'
        )
        .fromTo(
          '.welcome-copy',
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: dur(0.4), ease: EASE.out },
          '-=0.34'
        )
        .fromTo(
          '.welcome-card, .suggestion',
          { opacity: 0, y: 12 },
          {
            opacity: 1,
            y: 0,
            duration: dur(0.42),
            stagger: 0.07,
            ease: EASE.out
          },
          '-=0.26'
        )
    },
    { scope: welcomeRef }
  )

  return (
    <div className="chat-view">
      <div className="messages" ref={scrollRef} onScroll={handleScroll}>
        {messages.length === 0 ? (
          <div className="welcome" ref={welcomeRef}>
            <div className="welcome-art" aria-hidden>
              <img className="welcome-room" src={secretaryRoom} alt="" />
              <img className="welcome-hero" src={secretaryHero} alt="" />
              <span className="welcome-veil" />
            </div>
            <div className="welcome-inner">
              <div className="welcome-mark" aria-hidden>
                <span className="welcome-orb">
                  <span />
                </span>
                <span className="welcome-halo" />
              </div>
              <h1 className="welcome-title">{t('把重复操作，变成一条操作流。')}</h1>
              <p className="welcome-copy">
                {t('在画布上连接点击、输入和 AI 判断，保存后一键复用。')}
                <br />
                {t('按 Alt + Q 随时召唤，Esc 收起。')}
              </p>

              <section className="flow-launch welcome-card" aria-label={t('操作流')}>
                <div className="flow-launch-head">
                  <span className="flow-launch-icon" aria-hidden>
                    <FlowIcon width={18} height={18} />
                  </span>
                  <div className="flow-launch-heading">
                    <span className="flow-launch-kicker">OPERATION FLOW</span>
                    <strong>{t('操作流')}</strong>
                  </div>
                  <span className="flow-launch-core">{t('主要功能')}</span>
                </div>
                <p className="flow-launch-copy">
                  {t('把点击、输入和 AI 判断连成一条可复用的流程。')}
                </p>
                <div className="flow-launch-actions">
                  <button
                    type="button"
                    className="flow-launch-main"
                    onClick={() => onNewFlow('universal')}
                  >
                    <FlowIcon width={14} height={14} />
                    {t('全能操作流')}
                  </button>
                  <button
                    type="button"
                    className="flow-launch-secondary"
                    onClick={() => onNewFlow('simple')}
                  >
                    {t('简易操作流')}
                  </button>
                  <button
                    type="button"
                    className="flow-launch-link"
                    onClick={onOpenFlows}
                  >
                    {t('已保存的流程')} <span aria-hidden>→</span>
                  </button>
                </div>
              </section>

              {!hasApiConfig ? (
                <div className="setup-card welcome-card">
                  <div className="setup-text">
                    <strong>{t('先接入一个模型')}</strong>
                    <span>{t('支持任意 OpenAI 兼容接口，可自定义 Base URL。')}</span>
                  </div>
                  <button type="button" className="btn btn-primary" onClick={onOpenSettings}>
                    {t('打开设置')}
                  </button>
                </div>
              ) : (
                <div className="welcome-chat-hint">{t('或者直接在下方输入问题')}</div>
              )}
            </div>
          </div>
        ) : (
          messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              streaming={message.id === streamingId}
              onQuote={quoteMessage}
            />
          ))
        )}
        {pendingApprovals.map((request) => (
          <ApprovalCard key={request.id} request={request} onRespond={onRespond} />
        ))}
        {error ? (
          <div className="error-banner">
            <span className="error-icon">
              <AlertIcon width={15} height={15} />
            </span>
            <span className="error-text">{error}</span>
            {/设置|API|Base URL|模型/.test(error) ? (
              <button type="button" className="mini" onClick={onOpenSettings}>
                 {t('打开设置')}
              </button>
            ) : null}
            <button type="button" className="mini" onClick={onDismissError}>
              {t('关闭')}
            </button>
          </div>
        ) : null}
        <div className="scroll-anchor" />
      </div>
      <Composer
        running={running}
        focusNonce={focusNonce}
        chatMode={chatMode}
        thinkingLevel={thinkingLevel}
        quote={quote}
        onSend={onSend}
        onStop={onStop}
      />
    </div>
  )
}
