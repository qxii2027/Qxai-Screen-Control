import type { AgentConfig, AgentProvider, AgentStatus } from '@shared/types'
import type { BuiltinToolRegistry } from '../agent/builtinTools'
import { findExecutable } from '../mcp/manager'
import { CliAgentBackend } from './cli'
import { OpencodeBackend } from './opencode'
import { AgentToolBridge } from './toolBridge'
import type { AgentBackend, AgentChunk, AgentSendInput } from './types'

export interface AgentManagerOptions {
  getConfig: () => AgentConfig
  userDataDir: string
  desktopDir: string
  builtin: BuiltinToolRegistry
  log: (line: string) => void
  onStatusChange: () => void
}

/**
 * Owns the external-agent backend lifecycle. The provider is selected in
 * settings; opencode runs as a local `opencode serve` child, while Claude Code,
 * Codex and custom commands are launched per message.
 */
export class AgentManager {
  private readonly options: AgentManagerOptions
  private backend: AgentBackend | null = null
  private provider: AgentProvider = 'off'
  private bridge: AgentToolBridge | null = null
  private pluginCommand: string | undefined
  private pluginReady = false

  constructor(options: AgentManagerOptions) {
    this.options = options
  }

  isEnabled(): boolean {
    return this.provider !== 'off'
  }

  backendForSend(): AgentBackend | null {
    return this.backend
  }

  async applyConfig(config: AgentConfig): Promise<void> {
    if (config.provider === this.provider) {
      if (this.provider === 'opencode' && config.autoStart && this.backend) {
        void this.backend.start().then(() => this.registerTools()).catch(() => undefined)
      }
      if (this.provider === 'opencode' && config.exposeTools) this.ensureBridge()
      return
    }
    this.shutdownBackend()
    this.provider = config.provider
    if (config.provider === 'off') {
      this.options.onStatusChange()
      return
    }
    const deps = {
      getConfig: this.options.getConfig,
      userDataDir: this.options.userDataDir,
      desktopDir: this.options.desktopDir,
      log: this.options.log
    }
    this.backend =
      config.provider === 'opencode'
        ? new OpencodeBackend(deps)
        : new CliAgentBackend(config.provider, deps)
    if (config.provider === 'opencode') {
      if (config.exposeTools) {
        const bridge = this.ensureBridge()
        const prepared = bridge.preparePlugin()
        this.pluginCommand = prepared.command
        this.pluginReady = prepared.ready
      }
      if (config.autoStart) {
        void this.backend
          .start()
          .then(() => this.registerTools())
          .catch(() => undefined)
      }
    }
    this.options.onStatusChange()
  }

  private async registerTools(): Promise<void> {
    const config = this.options.getConfig()
    if (!config.exposeTools || !(this.backend instanceof OpencodeBackend)) return
    try {
      const bridge = this.ensureBridge()
      await bridge.start()
      const script = bridge.prepareMcpServer()
      const node = findExecutable('node')
      if (!node) {
        this.options.log('未找到 Node.js，无法启动 QxAI MCP 工具服务器')
        return
      }
      await this.backend.registerMcpServer('qxai', [node, script])
      this.pluginCommand = bridge.pluginCommand
      this.pluginReady = true
      this.options.onStatusChange()
    } catch (error) {
      this.options.log(
        `注册 QxAI MCP 工具失败：${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  async restart(): Promise<AgentStatus> {
    const config = this.options.getConfig()
    this.shutdownBackend()
    this.provider = 'off'
    await this.applyConfig(config)
    if (this.backend && config.provider === 'opencode') {
      try {
        await this.backend.start()
        await this.registerTools()
      } catch {
        // Status carries the error.
      }
    }
    this.options.onStatusChange()
    return this.status()
  }

  async preparePlugin(): Promise<{ command: string; ready: boolean }> {
    if (this.options.getConfig().provider !== 'opencode') {
      return { command: '', ready: false }
    }
    const bridge = this.ensureBridge()
    const prepared = bridge.preparePlugin()
    this.pluginCommand = prepared.command
    this.pluginReady = prepared.ready
    this.options.onStatusChange()
    return prepared
  }

  status(): AgentStatus {
    const config = this.options.getConfig()
    if (this.provider === 'off' || !this.backend) {
      return {
        provider: config.provider,
        state: 'off',
        detail: config.provider === 'off' ? '未启用外部 Agent' : '等待配置',
        pluginCommand: this.pluginCommand,
        pluginReady: this.pluginReady,
        logs: []
      }
    }
    const status = this.backend.status()
    return {
      ...status,
      pluginCommand: this.pluginCommand,
      pluginReady: this.pluginReady
    }
  }

  async *send(input: AgentSendInput): AsyncGenerator<AgentChunk> {
    if (!this.backend) throw new Error('外部 Agent 尚未配置')
    if (this.provider === 'opencode') {
      await this.backend.start()
      await this.registerTools()
    }
    yield* this.backend.send(input)
  }

  async shutdown(): Promise<void> {
    this.shutdownBackend()
    this.provider = 'off'
  }

  private ensureBridge(): AgentToolBridge {
    if (this.bridge) {
      void this.bridge.start().catch(() => undefined)
      return this.bridge
    }
    const bridge = new AgentToolBridge({
      builtin: this.options.builtin,
      userDataDir: this.options.userDataDir,
      log: this.options.log
    })
    this.bridge = bridge
    void bridge.start().catch((error) => {
      this.options.log(
        `工具桥接启动失败：${error instanceof Error ? error.message : String(error)}`
      )
    })
    this.pluginCommand = bridge.pluginCommand
    return bridge
  }

  private shutdownBackend(): void {
    this.backend?.stop()
    this.backend = null
  }
}
