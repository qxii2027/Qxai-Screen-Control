export type ToolCallStatus = 'pending' | 'running' | 'done' | 'denied' | 'error' | 'aborted'

export interface ToolCallRecord {
  id: string
  name: string
  displayName: string
  server: string
  args: Record<string, unknown>
  status: ToolCallStatus
  result?: string
  error?: string
  durationMs?: number
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  toolCalls?: ToolCallRecord[]
  error?: string
  aborted?: boolean
  /** Images attached to a user message (base64, without the data: prefix). */
  images?: ToolImage[]
  /** Files/folders attached by path. */
  files?: FileAttachment[]
}

/** Images currently attached to the composer; kept in the main process only. */
export interface ComposerDraft {
  text: string
  images: ToolImage[]
  files: FileAttachment[]
}

export interface CaptureRect {
  x: number
  y: number
  width: number
  height: number
}

export interface CaptureInitPayload {
  /** Screenshot as a data URL, sized to the display in CSS pixels. */
  image: string
  width: number
  height: number
}

export interface CaptureSelectedPayload {
  images: ToolImage[]
  /** Open the annotation editor for the first captured image. */
  annotate?: boolean
}

export type ToolFlowStepKind = 'click' | 'ai'

export interface ToolFlowStep {
  id: string
  kind: ToolFlowStepKind
  /** Position relative to the primary display bounds (0..1). */
  x: number
  y: number
  /** Wait before this step, in milliseconds. */
  delayMs: number
  /** Instructions for an AI write step. */
  prompt?: string
  /** Attach a screenshot for an AI write step. */
  screenshot?: boolean
  /** Press Enter after typing an AI write step. */
  pressEnter?: boolean
}

export type ToolFlowKind = 'simple' | 'universal'

export type UniversalNodeKind =
  | 'key'
  | 'type'
  | 'mouse'
  | 'aiWrite'
  | 'aiTool'
  | 'aiJudge'
  | 'windowAi'
  | 'regionAi'
  | 'diffWatch'
  | 'parallel'

export interface GraphPoint {
  x: number
  y: number
}

/** Normalized rectangle relative to the primary display (0..1). */
export interface GraphRect {
  x: number
  y: number
  width: number
  height: number
}

export type FlowTargetMode = 'screen' | 'window' | 'region'

/** Where an AI node looks and acts: the whole screen, a window or a region. */
export interface FlowTarget {
  mode: FlowTargetMode
  /** Window title or a unique fragment of it. */
  windowTitle?: string
  /** Preferred window handle; falls back to the title when the window restarts. */
  windowHwnd?: number
  /** Screen region for mode 'region'. */
  region?: GraphRect
  /** Bring a target window to the foreground before reading it. */
  focus?: boolean
}

export interface JudgeResult {
  id: string
  name: string
  /** When the AI should choose this result. */
  condition: string
}

export type ParallelConflictPolicy = 'queue' | 'abort' | 'skip'

export interface UniversalNode {
  id: string
  kind: UniversalNodeKind
  /** Graph canvas position. */
  x: number
  y: number
  /** Card size in graph units. Missing values fall back to per-kind defaults. */
  width?: number
  height?: number
  /** Collapse the card body; the header and output ports stay visible. */
  collapsed?: boolean
  /** Wait before executing this node, in milliseconds. */
  delayMs: number
  /** Key combination such as ctrl+shift+s, or a single key token. */
  keys?: string
  /** Text for type / aiWrite prompts. */
  text?: string
  prompt?: string
  screenshot?: boolean
  pressEnter?: boolean
  /** Mouse settings. */
  button?: 'left' | 'right'
  mouseAction?: 'click' | 'double' | 'drag'
  from?: GraphPoint
  to?: GraphPoint
  holdMs?: number
  /** AI-tool node: empty means all available tools. */
  toolNames?: string[]
  /** AI judge node results; each one owns an output port. */
  judgeResults?: JudgeResult[]
  /** Window / region / screen scope for AI nodes and diff watching. */
  target?: FlowTarget
  /** Diff watch polling interval in milliseconds. */
  pollMs?: number
  /** Diff watch sensitivity: percent of changed pixels that counts as a change. */
  changeThreshold?: number
  /** Parallel node: number of branch ports (2..6). */
  parallelCount?: number
  /** Parallel node: what to do when two branches need the mouse/keyboard at once. */
  conflictPolicy?: ParallelConflictPolicy
}

export interface UniversalEdge {
  id: string
  from: string
  to: string
  /** Output port on the source node: a judge result id, b0/b1… or done. */
  port?: string
}

export interface UniversalGraph {
  nodes: UniversalNode[]
  edges: UniversalEdge[]
  viewport?: { x: number; y: number; zoom: number }
}

/** Window entry offered by the flow editor's window picker. */
export interface FlowWindowInfo {
  title: string
  processName: string
  hwnd: number
  width: number
  height: number
  isCurrent: boolean
  desktopId: string
}

export interface ToolCatalogEntry {
  name: string
  server: string
  chinese: string
  description: string
  autoApproved: boolean
}

export interface FlowApprovalRequest {
  id: string
  toolName: string
  displayName: string
  args: Record<string, unknown>
}

export type FlowApprovalDecision = 'allow' | 'always' | 'deny'

export interface FlowApprovalResponse {
  id: string
  decision: FlowApprovalDecision
}

export interface ToolFlow {
  id: string
  name: string
  kind?: ToolFlowKind
  steps: ToolFlowStep[]
  graph?: UniversalGraph
  repeat: number
  /** Run on a separate Windows virtual desktop so the user can keep working. */
  runOnNewDesktop?: boolean
  /** Chat conversation that receives AI-write prompts and answers. */
  conversationId?: string
  createdAt: number
  updatedAt: number
}

export interface ToolsInitPayload {
  width: number
  height: number
  flow: ToolFlow | null
  mode: 'edit' | 'use'
}

export interface ToolsRunPayload {
  flow: ToolFlow
  repeat: number
  /** Save or update the flow before running. */
  save: { name: string } | null
  /** Overrides the flow's stored "run on a new desktop" option. */
  runOnNewDesktop?: boolean
}

export interface ToolsRunState {
  running: boolean
  round: number
  totalRounds: number
  step: number
  totalSteps: number
  label: string
}

/** State shown in the small always-on-top run control window. */
export interface FlowControlState {
  running: boolean
  /** Whether the flow runs on the separate automation desktop. */
  isolated: boolean
  /** Kept for compatibility; background input no longer pauses. */
  paused: boolean
  /** The active virtual desktop is the automation desktop. */
  onAutomation: boolean
  label: string
  round: number
  totalRounds: number
  step: number
  totalSteps: number
}

export interface ToolsZone {
  x: number
  y: number
  width: number
  height: number
}

export interface ToolsDonePayload {
  ok: boolean
  error?: string
  flow: ToolFlow
}

export interface ConversationSummary {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
}

export interface Conversation {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: ChatMessage[]
  history: LLMMessage[]
}

export interface LLMToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export type LLMContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } }

export type LLMMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | LLMContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: LLMToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string }

export interface ToolImage {
  mimeType: string
  /** base64 without a data: prefix */
  data: string
}

export interface ToolResult {
  text: string
  images?: ToolImage[]
}

export interface ApiProfile {
  id: string
  name: string
  baseUrl: string
  model: string
  apiKey: string
  temperature: number
  systemPrompt: string
  maxSteps: number
}

export interface McpServerConfig {
  id: string
  name: string
  command: string
  args: string[]
  env: Record<string, string>
  enabled: boolean
  cwd?: string
}

export type UiPreset = 'secretary' | 'glass' | 'minimal' | 'brutal'
export type UiLanguage = 'zh' | 'en'

export type ChatMode = 'say' | 'do'
export type ThinkingLevel = 'low' | 'medium' | 'high'

export interface FileAttachment {
  /** Absolute path on this computer. */
  path: string
  name: string
  isDirectory: boolean
}

export type AgentProvider = 'off' | 'opencode' | 'claude' | 'codex' | 'custom'
export type AgentState = 'off' | 'starting' | 'ready' | 'error'

export interface AgentConfig {
  provider: AgentProvider
  /** Start the agent backend (opencode serve) together with QxAI. */
  autoStart: boolean
  /** Working directory used by the agent; empty means the Windows desktop. */
  cwd: string
  /** Optional provider/model for opencode, e.g. opencode/glm-5.3-flash-free. */
  model: string
  /** Command template for the generic provider; must contain {prompt}. */
  customCommand: string
  /** Expose QxAI's read-only built-ins to opencode through a plugin. */
  exposeTools: boolean
}

export interface AgentStatus {
  provider: AgentProvider
  state: AgentState
  detail: string
  version?: string
  /** Dynamic install command for the generated opencode plugin. */
  pluginCommand?: string
  pluginReady?: boolean
  logs: string[]
}

export interface AppConfig {
  version: number
  profiles: ApiProfile[]
  activeProfileId: string
  mcpServers: McpServerConfig[]
  hotkey: string
  hideOnBlur: boolean
  autoStart: boolean
  maxToolResultChars: number
  toolTimeoutMs: number
  desktopContext: boolean
  uiPreset: UiPreset
  /** Interface language. */
  language: UiLanguage
  agent: AgentConfig
  /** say = chat only, do = full tool-using agent. */
  chatMode: ChatMode
  thinkingLevel: ThinkingLevel
  /** Offer a sandbox folder to the AI for file work. */
  fileSandbox: boolean
  /** Keep the floating window open when it loses focus. */
  windowPinned: boolean
  /** One-time migration marker: the bundled web-search server was offered. */
  webSearchMigrated: boolean
}

export type McpState = 'disabled' | 'connecting' | 'ready' | 'error'

export interface McpToolInfo {
  name: string
  namespacedName: string
  description: string
}

export interface McpServerStatus {
  id: string
  name: string
  state: McpState
  toolCount: number
  tools: McpToolInfo[]
  error?: string
  logs: string[]
}

export type ApprovalDecision = 'allow' | 'always' | 'deny'

export interface ApprovalRequest {
  id: string
  conversationId: string
  toolCallId: string
  toolName: string
  displayName: string
  serverName: string
  args: Record<string, unknown>
}

export type ChatStatus = 'running' | 'idle' | 'aborted' | 'error'

export type ChatEvent =
  | { type: 'user'; conversationId: string; message: ChatMessage }
  | { type: 'assistant-start'; conversationId: string; messageId: string }
  | { type: 'assistant-delta'; conversationId: string; messageId: string; delta: string }
  | { type: 'assistant-done'; conversationId: string; message: ChatMessage }
  | { type: 'tool-update'; conversationId: string; messageId: string; toolCall: ToolCallRecord }
  | { type: 'approval-needed'; conversationId: string; request: ApprovalRequest }
  | { type: 'status'; conversationId: string; status: ChatStatus; detail?: string }
  | { type: 'error'; conversationId: string; message: string; retryable?: boolean }

export interface PillState {
  visible: boolean
  text: string
  step: number
  maxSteps: number
  awaitingApproval: boolean
  running: boolean
}

export interface AppState {
  version: string
  autoStart: boolean
  running: boolean
  hotkey: string
  hotkeyRegistered: boolean
  encryptionAvailable: boolean
}

export interface TestResult {
  ok: boolean
  message: string
}

export interface SendResult {
  ok: boolean
  error?: string
}

export interface OpenAITool {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}
