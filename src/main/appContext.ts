import type {
  FileAttachment,
  ToolImage,
  AppConfig,
  AppState,
  ChatEvent,
  PillState,
  SendResult,
  TestResult
} from '@shared/types'
import type { ApiProfile, ApprovalDecision, McpServerConfig } from '@shared/types'
import { AgentRuntime } from './agent/runtime'
import type { BuiltinToolRegistry } from './agent/builtinTools'
import { ApprovalGate } from './approval'
import type { AgentBackend } from './agentBackend/types'
import { streamChatCompletion, testProfile as testApiProfile } from './llm/client'
import type { McpManager } from './mcp/manager'
import type { ConfigStore } from './storage/config'
import type { ConversationStore } from './storage/conversations'

function sandboxPrompt(dir: string): string {
  return [
    '[文件沙箱]',
    `沙箱目录：${dir}`,
    '需要反复修改、试验或生成中间文件时，可以先用 sandbox_import 把目标文件/文件夹复制进沙箱再操作，避免弄乱原文件；sandbox_list 查看沙箱内容，sandbox_status 查看目录与占用。',
    '大文件（约 200MB 以上）、网络盘文件、正在被程序占用或需要就地生效的文件，不要复制进沙箱，直接在原位置处理以节省时间。',
    '是否使用沙箱由你根据文件大小和操作方式自行判断。'
  ].join('\n')
}

export interface AppHooks {
  broadcast: (channel: string, payload?: unknown) => void
  showMain: () => void
  updatePill: (state: PillState) => void
  applyAutoStart: (enabled: boolean) => void
  registerHotkey: (accelerator: string) => boolean
  setHideOnBlur: (value: boolean) => void
  hideForInput: () => void
  applyAgentConfig: (config: AppConfig) => void
}

export interface AppContextOptions {
  appVersion: string
  configStore: ConfigStore
  conversations: ConversationStore
  mcp: McpManager
  desktopContextProvider?: () => Promise<string>
  builtinTools?: BuiltinToolRegistry
  getAgentBackend?: () => AgentBackend | null
}

export class AppContext {
  readonly configStore: ConfigStore
  readonly conversations: ConversationStore
  readonly mcp: McpManager
  readonly approvals = new ApprovalGate()
  readonly runtime: AgentRuntime

  private readonly appVersion: string
  private readonly desktopContextProvider?: () => Promise<string>
  private readonly builtinTools?: BuiltinToolRegistry
  private readonly getAgentBackend?: () => AgentBackend | null
  private hooks: AppHooks | null = null
  private mainVisible = true
  private hotkeyRegistered = true

  constructor(options: AppContextOptions) {
    this.appVersion = options.appVersion
    this.configStore = options.configStore
    this.conversations = options.conversations
    this.mcp = options.mcp
    this.desktopContextProvider = options.desktopContextProvider
    this.builtinTools = options.builtinTools
    this.builtinTools?.setSandboxEnabled(this.configStore.get().fileSandbox)
    this.getAgentBackend = options.getAgentBackend

    this.runtime = new AgentRuntime({
      streamChat: (opts) => streamChatCompletion(opts),
      getProfile: () => this.configStore.getActiveProfile(),
      getAgentBackend: () => this.getAgentBackend?.() ?? null,
      getTools: () => this.mcp.getOpenAITools(),
      getBuiltinTools: () => this.builtinTools?.definitions() ?? [],
      callBuiltinTool: (name, args) => {
        if (!this.builtinTools) throw new Error(`内置工具不可用：${name}`)
        return this.builtinTools.call(name, args)
      },
      isBuiltinTool: (name) => this.builtinTools?.isBuiltin(name) ?? false,
      isInputTool: (name) => this.builtinTools?.isInputTool(name) ?? false,
      isAutoApprovedTool: (name) => this.builtinTools?.isAutoApproved(name) ?? false,
      isReadOnlyBuiltinTool: (name) => this.builtinTools?.isReadOnly(name) ?? false,
      beforeInputTool: async () => {
        this.hooks?.hideForInput()
      },
      getSystemContext: async () => {
        const config = this.configStore.get()
        const parts: string[] = []
        if (config.fileSandbox) {
          const dir = this.builtinTools?.sandboxPath()
          if (dir) parts.push(sandboxPrompt(dir))
        }
        if (config.desktopContext && this.desktopContextProvider) {
          try {
            const context = await this.desktopContextProvider()
            if (context.trim()) parts.push(context)
          } catch {
            // Desktop context is optional.
          }
        }
        return parts.join('\n\n')
      },
      getSandboxPath: () =>
        this.configStore.get().fileSandbox ? (this.builtinTools?.sandboxPath() ?? null) : null,
      callTool: (name, args, signal) => this.mcp.callTool(name, args, signal),
      requestApproval: async (request) => {
        this.hooks?.showMain()
        return this.approvals.request(request)
      },
      emit: (event) => this.handleChatEvent(event),
      saveConversation: (conversation) => {
        conversation.updatedAt = Date.now()
        this.conversations.save(conversation)
      },
      maxToolResultChars: () => this.configStore.get().maxToolResultChars,
      toolTimeoutMs: () => this.configStore.get().toolTimeoutMs
    })

    this.runtime.onStatusChange(() => {
      this.emitPill()
    })
    this.mcp.onChange(() => {
      this.hooks?.broadcast('mcp:changed')
    })
  }

  setHooks(hooks: AppHooks): void {
    this.hooks = hooks
  }

  setHotkeyRegistered(value: boolean): void {
    this.hotkeyRegistered = value
  }

  async init(): Promise<void> {
    this.hooks?.broadcast('mcp:changed')
    await this.mcp.startAll()
    this.hooks?.broadcast('mcp:changed')
  }

  setMainVisible(visible: boolean): void {
    this.mainVisible = visible
    this.emitPill()
  }

  async send(
    conversationId: string,
    text: string,
    images: ToolImage[] = [],
    files: FileAttachment[] = []
  ): Promise<SendResult> {
    if (this.runtime.isRunning()) {
      return { ok: false, error: '已有任务正在运行，请先停止当前任务' }
    }
    if (!text.trim() && images.length === 0 && files.length === 0)
      return { ok: false, error: '请输入内容或添加图片/文件' }

    const conversation = this.conversations.get(conversationId)
    if (!conversation) return { ok: false, error: '会话不存在' }

    const profile = this.configStore.getActiveProfile()
    if (!profile || !profile.model.trim() || !profile.baseUrl.trim()) {
      return { ok: false, error: '请先在设置中填写 API Base URL 和模型名称' }
    }

    void this.runtime
      .run(conversation, text, images, files, {
        mode: this.configStore.get().chatMode,
        thinkingLevel: this.configStore.get().thinkingLevel
      })
      .catch((error) => {
        this.hooks?.broadcast('chat:event', {
          type: 'error',
          conversationId,
          message: error instanceof Error ? error.message : String(error)
        } satisfies ChatEvent)
      })
      .finally(() => {
        this.hooks?.broadcast('conversations:changed')
        this.emitPill()
      })

    return { ok: true }
  }

  abort(): void {
    this.approvals.rejectAll('deny')
    this.runtime.abort()
    this.emitPill()
  }

  respondApproval(id: string, decision: ApprovalDecision): boolean {
    const handled = this.approvals.respond(id, decision)
    this.emitPill()
    return handled
  }

  async saveConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
    const previous = this.configStore.get()
    const next: AppConfig = { ...previous, ...patch, version: 1 }
    let hotkeyError: string | null = null

    if (next.hotkey !== previous.hotkey) {
      const requested = next.hotkey
      const registered = this.hooks?.registerHotkey(requested) ?? true
      if (!registered) {
        this.hooks?.registerHotkey(previous.hotkey)
        next.hotkey = previous.hotkey
        this.hotkeyRegistered = true
        hotkeyError = `无法注册热键 ${requested}，可能被其他程序占用`
      } else {
        this.hotkeyRegistered = true
      }
    }

    const mcpChanged =
      JSON.stringify(previous.mcpServers) !== JSON.stringify(next.mcpServers)
    const agentChanged = JSON.stringify(previous.agent) !== JSON.stringify(next.agent)

    const saved = this.configStore.save(next)
    this.builtinTools?.setSandboxEnabled(saved.fileSandbox)
    this.hooks?.setHideOnBlur(saved.hideOnBlur)
    this.hooks?.applyAutoStart(saved.autoStart)
    if (agentChanged) this.hooks?.applyAgentConfig(saved)
    this.hooks?.broadcast('config:changed', saved)

    if (mcpChanged) {
      this.hooks?.broadcast('mcp:changed')
      void this.mcp.startAll().then(() => this.hooks?.broadcast('mcp:changed'))
    }

    if (hotkeyError) throw new Error(hotkeyError)
    return saved
  }

  getConfig(): AppConfig {
    return this.configStore.get()
  }

  async upsertMcpServer(server: McpServerConfig): Promise<void> {
    const config = this.configStore.get()
    const index = config.mcpServers.findIndex((item) => item.id === server.id)
    if (index >= 0) config.mcpServers[index] = server
    else config.mcpServers.push(server)
    this.configStore.save(config)
    this.hooks?.broadcast('mcp:changed')
    await this.mcp.startAll()
    this.hooks?.broadcast('mcp:changed')
  }

  async removeMcpServer(id: string): Promise<void> {
    const config = this.configStore.get()
    config.mcpServers = config.mcpServers.filter((item) => item.id !== id)
    this.configStore.save(config)
    this.hooks?.broadcast('mcp:changed')
    await this.mcp.startAll()
    this.hooks?.broadcast('mcp:changed')
  }

  async restartMcpServer(id: string): Promise<void> {
    await this.mcp.restart(id)
    this.hooks?.broadcast('mcp:changed')
  }

  testProfile(profile: ApiProfile): Promise<TestResult> {
    return testApiProfile(profile)
  }

  getAppState(): AppState {
    const config = this.configStore.get()
    return {
      version: this.appVersion,
      autoStart: config.autoStart,
      running: this.runtime.isRunning(),
      hotkey: config.hotkey,
      hotkeyRegistered: this.hotkeyRegistered,
      encryptionAvailable: this.configStore.encryptionAvailable
    }
  }

  async setAutoStart(enabled: boolean): Promise<AppState> {
    const config = this.configStore.get()
    config.autoStart = enabled
    this.configStore.save(config)
    this.hooks?.applyAutoStart(enabled)
    this.hooks?.broadcast('config:changed', config)
    return this.getAppState()
  }

  async shutdown(): Promise<void> {
    this.approvals.rejectAll('deny')
    this.runtime.abort()
    await this.mcp.stopAll()
  }

  private handleChatEvent(event: ChatEvent): void {
    if (event.type === 'approval-needed') {
      this.hooks?.showMain()
    }
    if (event.type === 'status' && !this.mainVisible) {
      // The task finished while the assistant was collapsed to the pill: bring
      // the full window back so the output is visible. It closes again on blur
      // (when hide-on-blur is enabled), rather than disappearing silently.
      this.hooks?.showMain()
    }
    this.hooks?.broadcast('chat:event', event)
    this.emitPill()
  }

  private emitPill(): void {
    const state = this.runtime.getState()
    const visible = !this.mainVisible && (state.running || state.awaitingApproval)
    const pill: PillState = {
      visible,
      text:
        state.text ||
        (state.awaitingApproval
          ? '等待你确认工具调用'
          : state.running
            ? '任务执行中…'
            : ''),
      step: state.step,
      maxSteps: state.maxSteps,
      awaitingApproval: state.awaitingApproval,
      running: state.running
    }
    this.hooks?.updatePill(pill)
  }
}
