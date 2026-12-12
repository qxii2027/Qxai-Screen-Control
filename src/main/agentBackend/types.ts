import type {
  AgentConfig,
  AgentProvider,
  AgentStatus,
  ChatMode,
  FileAttachment,
  ThinkingLevel,
  ToolCallStatus,
  ToolImage
} from '@shared/types'

export interface AgentToolUpdate {
  name: string
  displayName: string
  server: string
  args: Record<string, unknown>
  status: ToolCallStatus
  result?: string
  error?: string
}

export interface AgentChunk {
  text?: string
  tool?: AgentToolUpdate
}

export interface AgentSendInput {
  conversationId: string
  text: string
  images: ToolImage[]
  files: FileAttachment[]
  mode: ChatMode
  thinkingLevel: ThinkingLevel
  /** QxAI sandbox directory; present only while the sandbox is enabled. */
  sandboxDir?: string
  signal: AbortSignal
}

export interface AgentBackend {
  readonly provider: AgentProvider
  start(): Promise<void>
  stop(): void
  status(): AgentStatus
  send(input: AgentSendInput): AsyncGenerator<AgentChunk>
  preparePlugin?(): Promise<{ command: string; ready: boolean }>
}

export interface AgentBackendDeps {
  getConfig: () => AgentConfig
  userDataDir: string
  desktopDir: string
  log: (line: string) => void
}
