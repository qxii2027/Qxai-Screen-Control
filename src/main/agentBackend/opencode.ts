import { spawn as spawnProcess, spawnSync, type ChildProcess } from 'node:child_process'
import crossSpawn from 'cross-spawn'
import type { AgentConfig, AgentStatus, ToolImage } from '@shared/types'
import { findExecutable } from '../mcp/manager'
import type { AgentBackend, AgentBackendDeps, AgentChunk, AgentSendInput } from './types'

const MAX_LOG_LINES = 80
const START_TIMEOUT_MS = 25000
const MESSAGE_TIMEOUT_MS = 15 * 60 * 1000

const SYSTEM_NOTE = [
  'QxAI 桌面工具说明：QxAI 通过插件提供的外部工具名全部以 qxai_ 开头，属于 QxAI 桌面应用，不是你的内置工具。',
  '调用时必须使用完整的 qxai_* 名称，绝不要把它们与内置的 bash/read/edit 等工具混为一谈，也不要用内置同名工具代替。',
  'QxAI 工具的参数放在唯一参数 arguments 中，内容是一个 JSON 对象字符串；没有参数时传 "{}"。'
].join('\n')

interface OpencodeMessagePart {
  type?: string
  text?: string
  tool?: string
  state?: {
    status?: string
    input?: Record<string, unknown>
    output?: string
    title?: string
    error?: string
  }
}

interface OpencodeMessageResponse {
  info?: {
    error?: unknown
    providerID?: string
    modelID?: string
  }
  parts?: OpencodeMessagePart[]
}

/** Uses an `opencode serve` instance as QxAI's model backend. */
export class OpencodeBackend implements AgentBackend {
  readonly provider = 'opencode' as const
  private readonly deps: AgentBackendDeps
  private child: ChildProcess | null = null
  private baseUrl = ''
  private state: AgentStatus['state'] = 'off'
  private detail = '尚未启动'
  private version: string | undefined
  private logs: string[] = []
  private startPromise: Promise<void> | null = null
  private stopping = false
  private readonly sessions = new Map<string, string>()
  private readonly registeredMcp = new Set<string>()

  constructor(deps: AgentBackendDeps) {
    this.deps = deps
  }

  getBaseUrl(): string {
    return this.baseUrl
  }

  status(): AgentStatus {
    return {
      provider: 'opencode',
      state: this.state,
      detail: this.detail,
      version: this.version,
      logs: [...this.logs]
    }
  }

  private log(line: string): void {
    for (const part of line.split(/\r?\n/)) {
      if (!part.trim()) continue
      this.logs.push(part.slice(0, 500))
      if (this.logs.length > MAX_LOG_LINES) this.logs.shift()
      this.deps.log(`[opencode] ${part}`)
    }
  }

  async start(): Promise<void> {
    if (this.state === 'ready' && this.baseUrl) return
    if (this.startPromise) return this.startPromise
    this.startPromise = this.startInternal().finally(() => {
      this.startPromise = null
    })
    return this.startPromise
  }

  private async startInternal(): Promise<void> {
    this.stopping = false
    this.state = 'starting'
    this.detail = '正在启动 opencode serve…'
    const command = findExecutable('opencode')
    if (!command) {
      this.state = 'error'
      this.detail =
        '未找到 opencode。请先安装 opencode（如 npm i -g opencode-ai），安装后重启 QxAI 或点「重启」。'
      this.log(this.detail)
      throw new Error(this.detail)
    }

    try {
      const version = spawnSync(command, ['--version'], {
        encoding: 'utf8',
        timeout: 8000,
        shell: process.platform === 'win32'
      })
      const text = `${version.stdout ?? ''}${version.stderr ?? ''}`.trim()
      const match = /(\d+\.\d+\.\d+)/.exec(text)
      if (match) this.version = match[1]
    } catch {
      // Version is informational only.
    }

    const config = this.deps.getConfig()
    const cwd = config.cwd.trim() || this.deps.desktopDir
    this.log(`启动：${command} serve（cwd=${cwd}）`)
    const child = crossSpawn(command, ['serve', '--port', '0', '--hostname', '127.0.0.1'], {
      cwd,
      env: process.env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    this.child = child

    const url = await new Promise<string>((resolve, reject) => {
      let buffer = ''
      let settled = false
      const finish = (value: string | Error): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (value instanceof Error) reject(value)
        else resolve(value)
      }
      const timer = setTimeout(
        () => finish(new Error('opencode serve 启动超时（25 秒）')),
        START_TIMEOUT_MS
      )
      const onData = (chunk: Buffer): void => {
        const text = chunk.toString('utf8')
        buffer += text
        this.log(text.trim())
        const match = /http:\/\/127\.0\.0\.1:(\d+)/.exec(buffer)
        if (match) finish(`http://127.0.0.1:${match[1]}`)
      }
      child.stdout?.on('data', onData)
      child.stderr?.on('data', onData)
      child.once('error', (error) => finish(error instanceof Error ? error : new Error(String(error))))
      child.once('exit', (code) => {
        if (this.stopping) return
        finish(new Error(`opencode serve 已退出（code=${code ?? 'unknown'}）`))
      })
    }).catch((error) => {
      this.state = 'error'
      this.detail = error instanceof Error ? error.message : String(error)
      this.log(this.detail)
      this.stop()
      throw error
    })

    this.baseUrl = url
    this.log(`服务地址：${url}`)

    const healthy = await this.waitHealthy(url)
    if (!healthy) {
      this.state = 'error'
      this.detail = 'opencode serve 无响应'
      this.stop()
      throw new Error(this.detail)
    }
    this.state = 'ready'
    this.detail = 'opencode 已就绪'
    this.child?.once('exit', (code) => {
      if (this.stopping) return
      this.state = 'error'
      this.detail = `opencode serve 已退出（code=${code ?? 'unknown'}）`
      this.child = null
      this.baseUrl = ''
      this.sessions.clear()
      this.registeredMcp.clear()
    })
  }

  private async waitHealthy(base: string): Promise<boolean> {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        const response = await fetch(`${base}/global/health`, { signal: AbortSignal.timeout(2000) })
        if (response.ok) return true
      } catch {
        // Retry.
      }
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    return false
  }

  /** Adds QxAI's stdio MCP server to the running opencode instance. */
  async registerMcpServer(name: string, command: string[]): Promise<void> {
    if (!this.baseUrl || this.state !== 'ready') await this.start()
    if (this.registeredMcp.has(name)) return
    const response = await fetch(`${this.baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        config: { type: 'local', command, enabled: true }
      }),
      signal: AbortSignal.timeout(20000)
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`注册 QxAI MCP 工具失败：HTTP ${response.status} ${detail.slice(0, 200)}`)
    }
    this.registeredMcp.add(name)
    this.log(`QxAI MCP 工具已注册：${name}（${command.join(' ')}）`)
  }

  private async ensureSession(conversationId: string): Promise<string> {
    const existing = this.sessions.get(conversationId)
    if (existing) return existing
    const response = await fetch(`${this.baseUrl}/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'QxAI' }),
      signal: AbortSignal.timeout(15000)
    })
    if (!response.ok) throw new Error(`创建 opencode 会话失败：HTTP ${response.status}`)
    const session = (await response.json()) as { id?: string }
    if (!session.id) throw new Error('创建 opencode 会话失败：没有返回 id')
    this.sessions.set(conversationId, session.id)
    this.log(`新会话 ${session.id}（${conversationId}）`)
    return session.id
  }

  private model(): { providerID: string; modelID: string } | undefined {
    const raw = this.deps.getConfig().model.trim()
    if (!raw) return undefined
    const slash = raw.indexOf('/')
    if (slash <= 0 || slash === raw.length - 1) return undefined
    return { providerID: raw.slice(0, slash), modelID: raw.slice(slash + 1) }
  }

  async *send(input: AgentSendInput): AsyncGenerator<AgentChunk> {
    if (!this.baseUrl || this.state !== 'ready') await this.start()
    const sessionId = await this.ensureSession(input.conversationId)
    const fileNote =
      input.files.length > 0
        ? `\n\n[用户附加的文件/文件夹]\n${input.files
            .map((file) => `- ${file.path}${file.isDirectory ? '（文件夹）' : ''}`)
            .join('\n')}`
        : ''
    const sayNote =
      input.mode === 'say'
        ? '\n当前是 Say 模式：可以查看屏幕、窗口、文件等只读信息，但不要修改电脑、文件、设置，也不要执行任何会改变状态的工具；需要改动时请提示用户切换到 Do 模式。'
        : ''
    const sandboxNote = input.sandboxDir
      ? `\n[文件沙箱]\n可用沙箱目录：${input.sandboxDir}。需要反复修改或试验的文件，可以先把原文件复制到该目录再操作；大文件、网络盘文件或需要就地生效的文件直接在原位置处理，不要复制，以节省时间。`
      : ''
    const parts: Record<string, unknown>[] = []
    if (input.text.trim() || fileNote) {
      parts.push({ type: 'text', text: input.text.trim() + fileNote })
    }
    for (const image of input.images) {
      parts.push(this.filePart(image))
    }
    if (parts.length === 0) parts.push({ type: 'text', text: '' })

    const controller = new AbortController()
    const onAbort = (): void => controller.abort()
    input.signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => controller.abort(), MESSAGE_TIMEOUT_MS)
    try {
      const response = await fetch(`${this.baseUrl}/session/${sessionId}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parts,
          system: SYSTEM_NOTE + sayNote + sandboxNote,
          variant: input.thinkingLevel,
          ...(this.model() ? { model: this.model() } : {})
        }),
        signal: controller.signal
      })
      if (!response.ok) {
        const detail = await response.text().catch(() => '')
        throw new Error(`opencode 请求失败：HTTP ${response.status} ${detail.slice(0, 300)}`)
      }
      const payload = (await response.json()) as OpencodeMessageResponse
      const infoError = payload.info?.error
      if (infoError) {
        throw new Error(`opencode 返回错误：${this.errorText(infoError)}`)
      }
      const partsOut = payload.parts ?? []
      for (const part of partsOut) {
        if (part.type === 'tool') {
          const state = part.state ?? {}
          const status =
            state.status === 'completed' ? 'done' : state.status === 'error' ? 'error' : 'done'
          yield {
            tool: {
              name: part.tool ? `opencode.${part.tool}` : 'opencode.tool',
              displayName: state.title || part.tool || 'opencode 工具',
              server: 'opencode',
              args: state.input ?? {},
              status,
              result: state.output,
              error: state.error
            }
          }
        }
      }
      const text = partsOut
        .filter((part) => part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text as string)
        .join('')
      if (text) {
        // Emit in small slices so the chat animates instead of popping in.
        for (let index = 0; index < text.length; index += 48) {
          if (input.signal.aborted) return
          yield { text: text.slice(index, index + 48) }
          if (index + 48 < text.length) {
            await new Promise((resolve) => setTimeout(resolve, 8))
          }
        }
      }
    } catch (error) {
      if (input.signal.aborted) {
        try {
          await fetch(`${this.baseUrl}/session/${sessionId}/abort`, { method: 'POST' })
        } catch {
          // Ignore.
        }
        return
      }
      throw error
    } finally {
      clearTimeout(timer)
      input.signal.removeEventListener('abort', onAbort)
    }
  }

  private filePart(image: ToolImage): Record<string, unknown> {
    return {
      type: 'file',
      mime: image.mimeType,
      url: `data:${image.mimeType};base64,${image.data}`,
      filename: 'image.jpg'
    }
  }

  private errorText(error: unknown): string {
    if (!error || typeof error !== 'object') return String(error)
    const value = error as { name?: string; message?: string; data?: { message?: string } }
    return value.data?.message || value.message || value.name || JSON.stringify(error).slice(0, 300)
  }

  stop(): void {
    this.stopping = true
    this.sessions.clear()
    this.registeredMcp.clear()
    this.baseUrl = ''
    this.state = 'off'
    this.detail = '已停止'
    const child = this.child
    this.child = null
    if (child && child.exitCode === null) {
      try {
        child.kill()
      } catch {
        // Ignore.
      }
    }
  }
}
