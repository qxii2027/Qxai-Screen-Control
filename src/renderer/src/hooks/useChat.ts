import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ApprovalDecision,
  ApprovalRequest,
  AppConfig,
  ChatEvent,
  Conversation,
  ConversationSummary,
  FileAttachment,
  ToolImage
} from '@shared/types'
import { applyChatEvent } from '@shared/conversationEvents'
import { t } from '../i18n'

export interface ChatController {
  ready: boolean
  conversations: ConversationSummary[]
  activeId: string | null
  conversation: Conversation | null
  config: AppConfig | null
  running: boolean
  pendingApprovals: ApprovalRequest[]
  error: string | null
  focusNonce: number
  send: (text: string, images?: ToolImage[], files?: FileAttachment[]) => Promise<void>
  stop: () => Promise<void>
  respond: (id: string, decision: ApprovalDecision) => Promise<void>
  newConversation: () => Promise<void>
  selectConversation: (id: string) => Promise<void>
  renameConversation: (id: string, title: string) => Promise<void>
  deleteConversation: (id: string) => Promise<void>
  refreshConversations: () => Promise<void>
  refreshConfig: () => Promise<void>
  setConfig: (config: AppConfig) => void
  dismissError: () => void
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function useChat(): ChatController {
  const [ready, setReady] = useState(false)
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [conversation, setConversation] = useState<Conversation | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [running, setRunning] = useState(false)
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalRequest[]>([])
  const [error, setError] = useState<string | null>(null)
  const [focusNonce, setFocusNonce] = useState(0)
  const activeIdRef = useRef<string | null>(null)
  const deltaBuffer = useRef<{
    conversationId: string
    messageId: string
    text: string
  } | null>(null)
  const deltaTimer = useRef<number | null>(null)

  const flushDeltas = useCallback(() => {
    if (deltaTimer.current !== null) {
      window.clearTimeout(deltaTimer.current)
      deltaTimer.current = null
    }
    const buffered = deltaBuffer.current
    deltaBuffer.current = null
    if (!buffered) return
    setConversation((previous) => {
      if (!previous || previous.id !== buffered.conversationId) return previous
      return applyChatEvent(previous, {
        type: 'assistant-delta',
        conversationId: buffered.conversationId,
        messageId: buffered.messageId,
        delta: buffered.text
      })
    })
  }, [])

  const refreshConversations = useCallback(async () => {
    try {
      setConversations(await window.qxai.conversations.list())
    } catch (caught) {
      setError(describe(caught))
    }
  }, [])

  const refreshConfig = useCallback(async () => {
    try {
      setConfig(await window.qxai.config.get())
    } catch (caught) {
      setError(describe(caught))
    }
  }, [])

  const selectConversation = useCallback(async (id: string) => {
    try {
      const loaded = await window.qxai.conversations.get(id)
      if (!loaded) return
      activeIdRef.current = id
      setActiveId(id)
      setConversation(loaded)
      try {
        localStorage.setItem('qxai.activeConversation', id)
      } catch {
        // Ignore storage failures.
      }
    } catch (caught) {
      setError(describe(caught))
    }
  }, [])

  const handleEvent = useCallback(
    (event: ChatEvent) => {
      if (event.type === 'assistant-delta') {
        if (event.conversationId !== activeIdRef.current) return
        const buffered = deltaBuffer.current
        if (buffered && buffered.messageId === event.messageId) {
          buffered.text += event.delta
        } else {
          deltaBuffer.current = {
            conversationId: event.conversationId,
            messageId: event.messageId,
            text: event.delta
          }
        }
        if (deltaTimer.current === null) {
          // Coalesce token deltas to ~30fps: re-parsing Markdown on every token
          // is the main source of dropped frames during long answers.
          deltaTimer.current = window.setTimeout(() => {
            deltaTimer.current = null
            flushDeltas()
          }, 32)
        }
        return
      }

      flushDeltas()

      if (event.type === 'status') {
        setRunning(event.status === 'running')
        if (event.status !== 'running') setPendingApprovals([])
        return
      }
      if (event.type === 'error') {
        setError(event.message)
        setRunning(false)
        return
      }
      if (event.type === 'approval-needed') {
        setPendingApprovals((previous) =>
          previous.some((item) => item.id === event.request.id)
            ? previous
            : [...previous, event.request]
        )
        setRunning(true)
        return
      }
      if (event.conversationId !== activeIdRef.current) return
      setConversation((previous) => (previous ? applyChatEvent(previous, event) : previous))
      if (event.type === 'assistant-done') setRunning(false)
    },
    [flushDeltas]
  )

  useEffect(() => {
    let disposed = false
    const unsubscribe = [
      window.qxai.chat.onEvent(handleEvent),
      window.qxai.conversations.onChanged(() => {
        void refreshConversations()
      }),
      window.qxai.config.onChanged((next) => setConfig(next)),
      window.qxai.window.onShown(() => setFocusNonce((value) => value + 1))
    ]

    const initialize = async (): Promise<void> => {
      try {
        const [loadedConfig, list, appState, pendingApprovalsOnDisk] = await Promise.all([
          window.qxai.config.get(),
          window.qxai.conversations.list(),
          window.qxai.app.state(),
          window.qxai.approvals.pending()
        ])
        if (disposed) return
        setConfig(loadedConfig)
        setRunning(appState.running)
        setPendingApprovals(pendingApprovalsOnDisk)

        let summaries = list
        if (summaries.length === 0) {
          const created = await window.qxai.conversations.create()
          summaries = [
            {
              id: created.id,
              title: created.title,
              createdAt: created.createdAt,
              updatedAt: created.updatedAt,
              messageCount: 0
            }
          ]
        }
        if (disposed) return
        setConversations(summaries)
        let storedId: string | null = null
        try {
          storedId = localStorage.getItem('qxai.activeConversation')
        } catch {
          storedId = null
        }
        const initial = summaries.find((item) => item.id === storedId) ?? summaries[0]
        await selectConversation(initial.id)
        if (!disposed) setReady(true)
      } catch (caught) {
        if (!disposed) {
          setError(describe(caught))
          setReady(true)
        }
      }
    }

    void initialize()
    return () => {
      disposed = true
      if (deltaTimer.current !== null) {
        window.clearTimeout(deltaTimer.current)
        deltaTimer.current = null
      }
      for (const off of unsubscribe) off()
    }
  }, [handleEvent, refreshConversations, selectConversation])

  const send = useCallback(async (text: string, images: ToolImage[] = [], files: FileAttachment[] = []) => {
    const id = activeIdRef.current
    if (!id || (!text.trim() && images.length === 0 && files.length === 0)) return
    setError(null)
    const result = await window.qxai.chat.send(id, text, images, files)
    if (!result.ok) {
      setError(result.error ?? t('发送失败'))
      return
    }
    setRunning(true)
  }, [])

  const stop = useCallback(async () => {
    const id = activeIdRef.current
    if (!id) return
    await window.qxai.chat.abort(id)
  }, [])

  const respond = useCallback(async (id: string, decision: ApprovalDecision) => {
    setPendingApprovals((previous) => previous.filter((item) => item.id !== id))
    await window.qxai.approvals.respond(id, decision)
  }, [])

  const newConversation = useCallback(async () => {
    if (running) return
    try {
      const created = await window.qxai.conversations.create()
      await refreshConversations()
      await selectConversation(created.id)
      setFocusNonce((value) => value + 1)
    } catch (caught) {
      setError(describe(caught))
    }
  }, [running, refreshConversations, selectConversation])

  const renameConversation = useCallback(
    async (id: string, title: string) => {
      try {
        await window.qxai.conversations.rename(id, title)
        await refreshConversations()
        if (id === activeIdRef.current) {
          setConversation((previous) => (previous ? { ...previous, title } : previous))
        }
      } catch (caught) {
        setError(describe(caught))
      }
    },
    [refreshConversations]
  )

  const deleteConversation = useCallback(
    async (id: string) => {
      try {
        await window.qxai.conversations.remove(id)
        let list = await window.qxai.conversations.list()
        if (list.length === 0) {
          await window.qxai.conversations.create()
          list = await window.qxai.conversations.list()
        }
        setConversations(list)
        if (id === activeIdRef.current) {
          await selectConversation(list[0].id)
        }
      } catch (caught) {
        setError(describe(caught))
      }
    },
    [selectConversation]
  )

  return {
    ready,
    conversations,
    activeId,
    conversation,
    config,
    running,
    pendingApprovals,
    error,
    focusNonce,
    send,
    stop,
    respond,
    newConversation,
    selectConversation,
    renameConversation,
    deleteConversation,
    refreshConversations,
    refreshConfig,
    setConfig,
    dismissError: () => setError(null)
  }
}
