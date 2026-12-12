import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type {
  McpServerConfig,
  McpServerStatus,
  McpState,
  McpToolInfo,
  OpenAITool,
  ToolImage,
  ToolResult
} from '@shared/types'
import { toNamespacedToolName } from '../agent/toolNames'

interface DiscoveredTool extends McpToolInfo {
  inputSchema: Record<string, unknown>
}

interface ServerRuntime {
  config: McpServerConfig
  state: McpState
  client: Client | null
  transport: StdioClientTransport | null
  tools: DiscoveredTool[]
  error?: string
  logs: string[]
  closing: boolean
}

const MAX_LOG_LINES = 50
const CONNECT_TIMEOUT_MS = 240000
const CALL_TIMEOUT_MS = 30 * 60 * 1000
const MAX_DESCRIPTION_LENGTH = 1024

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Finds a runnable executable for MCP servers. GUI apps inherit the PATH from
 * Explorer, which does not always include a user-level Node.js install (or the
 * user installed Node after QxAI was launched), so fall back to the standard
 * install locations before giving up.
 */
export function findExecutable(command: string): string | null {
  if (!command) return null
  if (command.includes('/') || command.includes('\\')) {
    return existsSync(command) ? command : null
  }
  const names =
    process.platform === 'win32'
      ? [`${command}.cmd`, `${command}.exe`, `${command}.bat`, command]
      : [command]
  const dirs = new Set<string>()
  const pathValue = process.env.PATH ?? process.env.Path ?? ''
  for (const dir of pathValue.split(delimiter)) {
    if (dir) dirs.add(dir)
  }
  if (process.platform === 'win32') {
    const programFiles = process.env.ProgramFiles ?? 'C:\\Program Files'
    const programFilesX86 = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
    const localAppData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
    const appData = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')
    dirs.add(join(programFiles, 'nodejs'))
    dirs.add(join(programFilesX86, 'nodejs'))
    dirs.add(join(localAppData, 'Programs', 'nodejs'))
    dirs.add(join(appData, 'npm'))
    dirs.add(join(homedir(), 'scoop', 'shims'))
    dirs.add('C:\\ProgramData\\chocolatey\\bin')
  }
  for (const dir of dirs) {
    for (const name of names) {
      const full = join(dir, name)
      try {
        if (existsSync(full)) return full
      } catch {
        // Ignore inaccessible PATH entries.
      }
    }
  }
  return null
}

const NODE_COMMANDS = new Set(['npx', 'npm', 'node'])

function formatContent(result: {
  content?: unknown
  structuredContent?: unknown
  isError?: boolean
}): { text: string; isError: boolean; images: ToolImage[] } {
  const pieces: string[] = []
  const images: ToolImage[] = []
  const content = Array.isArray(result.content) ? result.content : []
  for (const item of content) {
    if (!item || typeof item !== 'object') continue
    const block = item as Record<string, unknown>
    const type = block.type
    if (type === 'text' && typeof block.text === 'string') {
      pieces.push(block.text)
    } else if (type === 'resource') {
      const resource = block.resource as Record<string, unknown> | undefined
      if (resource && typeof resource.text === 'string') {
        pieces.push(`[资源 ${String(resource.uri ?? '')}]\n${resource.text}`)
      } else {
        pieces.push(`[资源 ${String(resource?.uri ?? '')}]`)
      }
    } else if (type === 'resource_link') {
      pieces.push(`[资源链接 ${String(block.uri ?? '')}]`)
    } else if (type === 'image') {
      if (typeof block.data === 'string' && block.data.length > 0) {
        images.push({
          mimeType:
            typeof block.mimeType === 'string' ? block.mimeType : 'image/png',
          data: block.data
        })
      }
      pieces.push(`[图片 ${String(block.mimeType ?? 'image')}]`)
    } else if (type === 'audio') {
      pieces.push(`[音频 ${String(block.mimeType ?? 'audio')}]`)
    } else {
      pieces.push(JSON.stringify(block).slice(0, 2000))
    }
  }

  if (pieces.length === 0 && result.structuredContent !== undefined) {
    pieces.push(JSON.stringify(result.structuredContent))
  }
  return {
    text: pieces.join('\n\n') || '（工具未返回内容）',
    isError: result.isError === true,
    images
  }
}

export class McpManager {
  private readonly getServers: () => McpServerConfig[]
  private readonly defaultCwd?: string
  private runtimes = new Map<string, ServerRuntime>()
  private toolMap = new Map<string, { runtime: ServerRuntime; toolName: string }>()
  private readonly changeListeners = new Set<() => void>()

  constructor(getServers: () => McpServerConfig[], options?: { defaultCwd?: string }) {
    this.getServers = getServers
    this.defaultCwd = options?.defaultCwd
  }

  onChange(listener: () => void): () => void {
    this.changeListeners.add(listener)
    return () => this.changeListeners.delete(listener)
  }

  async startAll(): Promise<void> {
    await this.stopAll()

    const configs = this.getServers()
    for (const config of configs) {
      this.runtimes.set(config.id, {
        config,
        state: config.enabled ? 'connecting' : 'disabled',
        client: null,
        transport: null,
        tools: [],
        logs: [],
        closing: false
      })
    }
    this.emitChange()

    await Promise.all(
      [...this.runtimes.values()]
        .filter((runtime) => runtime.config.enabled)
        .map((runtime) => this.connectRuntime(runtime))
    )
    this.rebuildToolMap()
    this.emitChange()
  }

  async restart(id: string): Promise<void> {
    const runtime = this.runtimes.get(id)
    if (!runtime) return
    await this.closeRuntime(runtime)
    runtime.tools = []
    runtime.error = undefined
    runtime.state = runtime.config.enabled ? 'connecting' : 'disabled'
    this.rebuildToolMap()
    this.emitChange()

    if (runtime.config.enabled) {
      await this.connectRuntime(runtime)
      this.rebuildToolMap()
      this.emitChange()
    }
  }

  async stopAll(): Promise<void> {
    const runtimes = [...this.runtimes.values()]
    this.runtimes = new Map()
    this.toolMap = new Map()
    await Promise.all(runtimes.map((runtime) => this.closeRuntime(runtime)))
    this.emitChange()
  }

  statuses(): McpServerStatus[] {
    return [...this.runtimes.values()].map((runtime) => ({
      id: runtime.config.id,
      name: runtime.config.name,
      state: runtime.state,
      toolCount: runtime.tools.length,
      tools: runtime.tools.map(({ name, namespacedName, description }) => ({
        name,
        namespacedName,
        description
      })),
      error: runtime.error,
      logs: [...runtime.logs]
    }))
  }

  getOpenAITools(): OpenAITool[] {
    const tools: OpenAITool[] = []
    for (const runtime of this.runtimes.values()) {
      if (runtime.state !== 'ready') continue
      for (const tool of runtime.tools) {
        tools.push({
          type: 'function',
          function: {
            name: tool.namespacedName,
            description: tool.description.slice(0, MAX_DESCRIPTION_LENGTH),
            parameters: tool.inputSchema
          }
        })
      }
    }
    return tools
  }

  async callTool(
    namespacedName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<ToolResult> {
    const entry = this.toolMap.get(namespacedName)
    if (!entry) throw new Error(`未知工具：${namespacedName}（MCP 服务器可能未连接）`)
    const { runtime, toolName } = entry
    if (!runtime.client || runtime.state !== 'ready') {
      throw new Error(`MCP 服务器 ${runtime.config.name} 未就绪`)
    }

    const result = (await runtime.client.callTool(
      { name: toolName, arguments: args },
      undefined,
      { signal, timeout: CALL_TIMEOUT_MS }
    )) as {
      content?: unknown
      structuredContent?: unknown
      isError?: boolean
    }

    const formatted = formatContent(result)
    if (formatted.isError) throw new Error(formatted.text)
    return {
      text: formatted.text,
      images: formatted.images.length > 0 ? formatted.images : undefined
    }
  }

  private async connectRuntime(runtime: ServerRuntime): Promise<void> {
    const log = (line: string): void => {
      for (const part of line.split(/\r?\n/)) {
        if (!part.trim()) continue
        runtime.logs.push(part)
        if (runtime.logs.length > MAX_LOG_LINES) runtime.logs.shift()
      }
    }

    log(`正在启动：${runtime.config.command} ${runtime.config.args.join(' ')}`)
    runtime.state = 'connecting'
    runtime.error = undefined
    runtime.closing = false

    const requestedCommand = runtime.config.command
    const resolvedCommand = findExecutable(requestedCommand)
    const requestedBase = requestedCommand.toLowerCase().replace(/\.(cmd|exe|bat)$/, '')
    if (!resolvedCommand && NODE_COMMANDS.has(requestedBase)) {
      runtime.state = 'error'
      runtime.error =
        '未找到 Node.js / npx。请先安装 Node.js 20+（https://nodejs.org/），安装后重启 QxAI；' +
        '如果已经安装，可在「编辑」里把命令改成 npx.cmd 的完整路径（例如 C:\\Program Files\\nodejs\\npx.cmd）。'
      log(runtime.error)
      this.emitChange()
      return
    }
    const command = resolvedCommand ?? requestedCommand
    if (resolvedCommand && resolvedCommand !== requestedCommand) {
      log(`已解析可执行文件：${resolvedCommand}`)
    }
    if (NODE_COMMANDS.has(requestedBase)) {
      const nodePath = findExecutable('node')
      if (nodePath) {
        try {
          const version = execFileSync(nodePath, ['--version'], { encoding: 'utf8', timeout: 5000 }).trim()
          log(`Node.js ${version}（${nodePath}）`)
        } catch (error) {
          log(`读取 Node.js 版本失败：${errorMessage(error)}`)
        }
      }
    }

    try {
      const transport = new StdioClientTransport({
        command,
        args: runtime.config.args,
        env: runtime.config.env,
        cwd: runtime.config.cwd?.trim() || this.defaultCwd,
        stderr: 'pipe'
      })
      const client = new Client({ name: 'qxai-control-tool', version: '0.1.0' })
      runtime.transport = transport
      runtime.client = client

      transport.stderr?.on('data', (chunk: Buffer | string) => {
        log(chunk.toString('utf8'))
        this.emitChange()
      })
      transport.onclose = () => {
        if (runtime.closing) return
        runtime.state = 'error'
        const detail = [...runtime.logs]
          .reverse()
          .find((line) => !line.startsWith('正在启动') && !line.startsWith('已解析'))
        runtime.error = detail
          ? `MCP 服务器进程已退出：${detail.slice(0, 200)}`
          : 'MCP 服务器进程已退出'
        runtime.tools = []
        runtime.client = null
        runtime.transport = null
        this.rebuildToolMap()
        this.emitChange()
      }
      transport.onerror = (error) => {
        log(`transport 错误：${error.message}`)
        this.emitChange()
      }

      log('首次启动时 npx 需要下载依赖，可能要 1～3 分钟；后续启动会使用缓存。')
      await withTimeout(
        client.connect(transport, { timeout: CONNECT_TIMEOUT_MS }),
        CONNECT_TIMEOUT_MS + 5000,
        'MCP 服务器启动超时（首次下载依赖可能较慢，可点击重启重试）'
      )

      const listed = (await withTimeout(
        client.listTools(undefined, { timeout: 60000 }),
        60000,
        '获取工具列表超时'
      )) as { tools?: { name: string; description?: string; inputSchema?: unknown }[] }

      runtime.tools = (listed.tools ?? []).map((tool) => ({
        name: tool.name,
        namespacedName: toNamespacedToolName(runtime.config.name, tool.name),
        description: tool.description || tool.name,
        inputSchema:
          tool.inputSchema && typeof tool.inputSchema === 'object'
            ? (tool.inputSchema as Record<string, unknown>)
            : { type: 'object', properties: {} }
      }))
      runtime.state = 'ready'
      log(`已连接，发现 ${runtime.tools.length} 个工具`)
    } catch (error) {
      runtime.state = 'error'
      const detail = [...runtime.logs]
        .reverse()
        .find((line) => !line.startsWith('正在启动') && !line.startsWith('已解析'))
      runtime.error = detail
        ? `${errorMessage(error)}：${detail.slice(0, 200)}`
        : errorMessage(error)
      log(`连接失败：${runtime.error}`)
      if (runtime.client) {
        try {
          await runtime.client.close()
        } catch {
          // Ignore close errors.
        }
      }
      runtime.client = null
      runtime.transport = null
      runtime.tools = []
    }

    this.rebuildToolMap()
    this.emitChange()
  }

  private async closeRuntime(runtime: ServerRuntime): Promise<void> {
    runtime.closing = true
    const client = runtime.client
    runtime.client = null
    runtime.transport = null
    runtime.tools = []
    if (client) {
      try {
        await client.close()
      } catch {
        // Ignore close errors.
      }
    }
    runtime.state = runtime.config.enabled ? 'disabled' : 'disabled'
  }

  private rebuildToolMap(): void {
    const map = new Map<string, { runtime: ServerRuntime; toolName: string }>()
    const used = new Set<string>()
    for (const runtime of this.runtimes.values()) {
      if (runtime.state !== 'ready') continue
      for (const tool of runtime.tools) {
        let namespacedName = tool.namespacedName
        let suffix = 2
        while (used.has(namespacedName)) {
          const tail = `__${suffix}`
          namespacedName = `${tool.namespacedName.slice(0, 64 - tail.length)}${tail}`
          suffix += 1
        }
        used.add(namespacedName)
        tool.namespacedName = namespacedName
        map.set(namespacedName, { runtime, toolName: tool.name })
      }
    }
    this.toolMap = map
  }

  private emitChange(): void {
    for (const listener of this.changeListeners) listener()
  }
}
