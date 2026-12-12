import type {
  ApiProfile,
  AppConfig,
  AppState,
  ApprovalDecision,
  ApprovalRequest,
  ChatEvent,
  Conversation,
  ConversationSummary,
  FileAttachment,
  FlowApprovalDecision,
  FlowApprovalRequest,
  FlowControlState,
  FlowWindowInfo,
  McpServerConfig,
  McpServerStatus,
  CaptureInitPayload,
  CaptureRect,
  AgentStatus,
  CaptureSelectedPayload,
  PillState,
  SendResult,
  TestResult,
  ToolCatalogEntry,
  ToolFlow,
  ToolImage,
  ToolsDonePayload,
  ToolsInitPayload,
  ToolsRunPayload,
  ToolsRunState,
  ToolsZone
} from '@shared/types'

export interface QxaiFlowApi {
  open: (flowId?: string, mode?: 'edit' | 'use') => Promise<boolean>
  initData: () => Promise<ToolsInitPayload | null>
  onInit: (callback: (payload: ToolsInitPayload) => void) => () => void
  onMode: (callback: (payload: { edit: boolean }) => void) => () => void
  onRunState: (callback: (state: ToolsRunState) => void) => () => void
  onRunBegin: (callback: (flow: ToolFlow) => void) => () => void
  onDone: (callback: (payload: ToolsDonePayload) => void) => () => void
  onApproval: (callback: (request: FlowApprovalRequest) => void) => () => void
  run: (payload: ToolsRunPayload) => Promise<{ ok: boolean; error?: string }>
  setMode: (edit: boolean) => Promise<void>
  suspendAlt: (suspended: boolean) => Promise<void>
  respondApproval: (id: string, decision: FlowApprovalDecision) => Promise<void>
  close: () => Promise<void>
  catalog: () => Promise<ToolCatalogEntry[]>
  windows: () => Promise<FlowWindowInfo[]>
}

export interface QxaiToolsApi {
  open: (flowId?: string, mode?: 'edit' | 'use') => Promise<boolean>
  initData: () => Promise<ToolsInitPayload | null>
  onInit: (callback: (payload: ToolsInitPayload) => void) => () => void
  onAlt: (callback: (payload: { down: boolean }) => void) => () => void
  onRunState: (callback: (state: ToolsRunState) => void) => () => void
  onRunBegin: (callback: (flow: ToolFlow) => void) => () => void
  onDone: (callback: (payload: ToolsDonePayload) => void) => () => void
  run: (payload: ToolsRunPayload) => Promise<{ ok: boolean; error?: string }>
  setZones: (zones: ToolsZone[]) => void
  close: () => Promise<void>
  flows: () => Promise<ToolFlow[]>
  saveFlow: (flow: ToolFlow) => Promise<ToolFlow | null>
  deleteFlow: (id: string) => Promise<void>
}

export interface QxaiFlowControlApi {
  onState: (callback: (state: FlowControlState) => void) => () => void
  interrupt: () => Promise<boolean>
  toggleDesktop: () => Promise<boolean>
}

export interface QxaiApi {
  mode: 'main' | 'pill' | 'capture' | 'tools' | 'flow' | 'flowControl'
  chat: {
    send: (
      conversationId: string,
      text: string,
      images?: ToolImage[],
      files?: FileAttachment[]
    ) => Promise<SendResult>
    abort: (conversationId: string) => Promise<void>
    onEvent: (callback: (event: ChatEvent) => void) => () => void
  }
  approvals: {
    respond: (id: string, decision: ApprovalDecision) => Promise<boolean>
    pending: () => Promise<ApprovalRequest[]>
  }
  conversations: {
    list: () => Promise<ConversationSummary[]>
    get: (id: string) => Promise<Conversation | null>
    create: (title?: string) => Promise<Conversation>
    rename: (id: string, title: string) => Promise<void>
    remove: (id: string) => Promise<void>
    onChanged: (callback: () => void) => () => void
  }
  agent: {
    status: () => Promise<AgentStatus | null>
    restart: () => Promise<AgentStatus | null>
    preparePlugin: () => Promise<{ command: string; ready: boolean } | null>
    onStatus: (callback: (status: AgentStatus) => void) => () => void
  }
  draft: {
    get: () => Promise<{ text: string; images: ToolImage[]; files: FileAttachment[] }>
    set: (draft: { text?: string; images?: ToolImage[]; files?: FileAttachment[] }) => Promise<void>
  }
  files: {
    getPath: (file: File) => string
  }
  capture: {
    onSelected: (callback: (payload: CaptureSelectedPayload) => void) => () => void
    onInit: (callback: (payload: CaptureInitPayload) => void) => () => void
    initData: () => Promise<CaptureInitPayload | null>
    takePending: () => Promise<CaptureSelectedPayload | null>
    confirm: (rects: CaptureRect[], annotate?: boolean) => Promise<void>
    cancel: () => Promise<void>
  }
  tools: QxaiToolsApi
  flow: QxaiFlowApi
  flowControl: QxaiFlowControlApi
  config: {
    get: () => Promise<AppConfig>
    save: (patch: Partial<AppConfig>) => Promise<AppConfig>
    testProfile: (profile: ApiProfile) => Promise<TestResult>
    onChanged: (callback: (config: AppConfig) => void) => () => void
  }
  mcp: {
    list: () => Promise<McpServerStatus[]>
    upsert: (server: McpServerConfig) => Promise<void>
    remove: (id: string) => Promise<void>
    restart: (id: string) => Promise<void>
    onChanged: (callback: () => void) => () => void
  }
  pill: {
    onState: (callback: (state: PillState) => void) => () => void
    showMain: () => Promise<void>
    expandConfirm: () => Promise<void>
    collapse: () => Promise<void>
    endTask: () => Promise<void>
  }
  window: {
    hide: () => Promise<void>
    show: () => Promise<void>
    onShown: (callback: () => void) => () => void
    onWillHide: (callback: () => void) => () => void
    onOpenSettings: (callback: () => void) => () => void
    setPinned: (pinned: boolean) => Promise<void>
    keepOpen: () => void
  }
  app: {
    state: () => Promise<AppState>
    setAutoStart: (enabled: boolean) => Promise<AppState>
    openDataDir: () => Promise<void>
    quit: () => Promise<void>
  }
}

declare global {
  interface Window {
    qxai: QxaiApi
  }
}
