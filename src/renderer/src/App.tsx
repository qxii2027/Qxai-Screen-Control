import { useEffect, useRef, useState } from 'react'
import type { AppConfig, AppState } from '@shared/types'
import { CaptureApp } from './CaptureApp'
import { FlowApp } from './FlowApp'
import { FlowControlApp } from './FlowControlApp'
import { ToolsApp } from './ToolsApp'
import { ChatView } from './components/ChatView'
import { ConversationList } from './components/ConversationList'
import { Header } from './components/Header'
import { Settings } from './components/Settings'
import { ToolsPanel } from './components/ToolsPanel'
import { PillApp } from './PillApp'
import { useChat } from './hooks/useChat'
import {
  DURATION,
  EASE,
  dur,
  gsap,
  reducedMotion,
  springSoft,
  useGSAP
} from './lib/motion'

function MainApp(): React.JSX.Element {
  const chat = useChat()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [appState, setAppState] = useState<AppState | null>(null)
  const [pinned, setPinned] = useState(false)
  const shellRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.qxai.app.state().then(setAppState)
  }, [])

  useEffect(() => {
    if (!chat.config) return
    setPinned(chat.config.windowPinned === true)
  }, [chat.config])

  const togglePinned = (): void => {
    const next = !pinned
    setPinned(next)
    void window.qxai.window.setPinned(next)
    void window.qxai.config.save({ windowPinned: next })
  }

  const openFlows = (): void => {
    setHistoryOpen(false)
    setToolsOpen(true)
  }

  const newFlow = (kind: 'simple' | 'universal'): void => {
    setHistoryOpen(false)
    if (kind === 'universal') {
      void window.qxai.flow.open(undefined, 'edit')
    } else {
      void window.qxai.tools.open(undefined, 'edit')
    }
  }

  useEffect(() => {
    const shell = shellRef.current
    if (!shell) return

    const animateIn = (): void => {
      gsap.killTweensOf(shell)
      gsap.fromTo(
        shell,
        { opacity: 0, y: 22, scale: 0.968 },
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: dur(0.66),
          ease: springSoft,
          force3D: true,
          clearProps: 'transform'
        }
      )
    }

    const animateOut = (): void => {
      gsap.killTweensOf(shell)
      gsap.to(shell, {
        opacity: 0,
        y: 14,
        scale: 0.984,
        duration: dur(DURATION.fast),
        ease: EASE.in,
        force3D: true,
        overwrite: true
      })
    }

    animateIn()
    const unsubscribe = [
      window.qxai.window.onShown(animateIn),
      window.qxai.window.onWillHide(animateOut),
      window.qxai.window.onOpenSettings(() => {
        setSettingsOpen(true)
        setHistoryOpen(false)
      })
    ]
    return () => {
      for (const off of unsubscribe) off()
    }
  }, [])

  useGSAP(
    () => {
      if (reducedMotion) return
      gsap.to('.aurora-blob.a', {
        x: 74,
        y: -48,
        scale: 1.18,
        duration: 18,
        repeat: -1,
        yoyo: true,
        ease: EASE.breathe,
        force3D: true
      })
      gsap.to('.aurora-blob.b', {
        x: -62,
        y: 42,
        scale: 0.9,
        duration: 23,
        repeat: -1,
        yoyo: true,
        ease: EASE.breathe,
        force3D: true
      })
    },
    { scope: shellRef }
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      if (settingsOpen) return
      if (toolsOpen) return
      if (historyOpen) {
        setHistoryOpen(false)
        return
      }
      void window.qxai.window.hide()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settingsOpen, historyOpen, toolsOpen])

  const activeProfile = chat.config?.profiles.find(
    (profile) => profile.id === chat.config?.activeProfileId
  )
  const agentProvider = chat.config?.agent?.provider ?? 'off'
  const agentOn = agentProvider !== 'off'
  const hasApiConfig =
    agentOn || Boolean(activeProfile?.model.trim() && activeProfile?.baseUrl.trim())
  const modelName = agentOn
    ? `Agent · ${agentProvider}`
    : (activeProfile?.model ?? '')

  return (
    <div className="app-shell" ref={shellRef}>
      <div className="aurora" aria-hidden>
        <span className="aurora-blob a" />
        <span className="aurora-blob b" />
      </div>
      <Header
        modelName={modelName}
        running={chat.running}
        awaitingApproval={chat.pendingApprovals.length > 0}
        historyOpen={historyOpen}
        pinned={pinned}
        onNew={() => {
          setHistoryOpen(false)
          void chat.newConversation()
        }}
        onToggleHistory={() => setHistoryOpen((value) => !value)}
        onOpenFlows={openFlows}
        onOpenSettings={() => {
          setHistoryOpen(false)
          setSettingsOpen(true)
        }}
        onTogglePin={togglePinned}
        onHide={() => void window.qxai.window.hide()}
      />
      {historyOpen ? (
        <ConversationList
          conversations={chat.conversations}
          activeId={chat.activeId}
          disabled={chat.running}
          onSelect={(id) => {
            setHistoryOpen(false)
            void chat.selectConversation(id)
          }}
          onRename={(id, title) => void chat.renameConversation(id, title)}
          onDelete={(id) => void chat.deleteConversation(id)}
          onClose={() => setHistoryOpen(false)}
        />
      ) : null}
      <ChatView
        conversation={chat.conversation}
        running={chat.running}
        pendingApprovals={chat.pendingApprovals}
        error={chat.error}
        focusNonce={chat.focusNonce}
        hasApiConfig={hasApiConfig}
        chatMode={chat.config?.chatMode ?? 'do'}
        thinkingLevel={chat.config?.thinkingLevel ?? 'medium'}
        onSend={(text, images, files) => void chat.send(text, images, files)}
        onStop={() => void chat.stop()}
        onRespond={(id, decision) => void chat.respond(id, decision)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenFlows={openFlows}
        onNewFlow={newFlow}
        onDismissError={chat.dismissError}
      />
      {toolsOpen ? <ToolsPanel onClose={() => setToolsOpen(false)} /> : null}
      {settingsOpen && chat.config ? (
        <Settings
          config={chat.config}
          appState={appState}
          onClose={() => setSettingsOpen(false)}
          onSaved={(config) => {
            chat.setConfig(config)
            void window.qxai.app.state().then(setAppState)
          }}
          onAppState={setAppState}
        />
      ) : null}
    </div>
  )
}

function useUiTheme(): void {
  useEffect(() => {
    const apply = (config: AppConfig): void => {
      document.documentElement.dataset.theme = config.uiPreset ?? 'secretary'
    }
    void window.qxai.config
      .get()
      .then(apply)
      .catch(() => {
        document.documentElement.dataset.theme = 'secretary'
      })
    return window.qxai.config.onChanged(apply)
  }, [])
}

export default function App(): React.JSX.Element {
  useUiTheme()
  const params = new URLSearchParams(window.location.search)
  const isFlowControl =
    window.qxai?.mode === 'flowControl' || params.get('window') === 'flowControl'
  if (isFlowControl) return <FlowControlApp />
  const isCapture = window.qxai?.mode === 'capture' || params.get('window') === 'capture'
  if (isCapture) return <CaptureApp />
  const isFlow = window.qxai?.mode === 'flow' || params.get('window') === 'flow'
  if (isFlow) return <FlowApp />
  const isTools = window.qxai?.mode === 'tools' || params.get('window') === 'tools'
  if (isTools) return <ToolsApp />
  const isPill = window.qxai?.mode === 'pill' || params.get('window') === 'pill'
  if (isPill) return <PillApp />
  return <MainApp />
}
