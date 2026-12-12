import { randomUUID } from 'node:crypto'
import type {
  ApiProfile,
  ApprovalDecision,
  ApprovalRequest,
  ChatEvent,
  ChatMessage,
  ChatMode,
  FileAttachment,
  Conversation,
  LLMContentPart,
  LLMMessage,
  LLMToolCall,
  OpenAITool,
  ToolCallRecord,
  ThinkingLevel,
  ToolImage,
  ToolResult
} from '@shared/types'
import type { ChatChunk } from '../llm/client'
import { deriveTitle } from '../storage/conversations'
import { parseNamespacedToolName } from './toolNames'
import { DsmlFilter } from './dsml'
import type { AgentBackend } from '../agentBackend/types'

export interface AgentRunState {
  running: boolean
  text: string
  step: number
  maxSteps: number
  awaitingApproval: boolean
}

export type NumberSource = number | (() => number)

export interface AgentDeps {
  streamChat: (opts: {
    profile: ApiProfile
    messages: LLMMessage[]
    tools: OpenAITool[]
    reasoningEffort?: ThinkingLevel
    signal: AbortSignal
  }) => AsyncGenerator<ChatChunk>
  getProfile: () => ApiProfile | undefined
  getTools: () => OpenAITool[]
  getSystemContext?: () => Promise<string>
  getSandboxPath?: () => string | null
  getAgentBackend?: () => AgentBackend | null
  callTool: (
    namespacedName: string,
    args: Record<string, unknown>,
    signal: AbortSignal
  ) => Promise<string | ToolResult>
  getBuiltinTools?: () => OpenAITool[]
  callBuiltinTool?: (
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal
  ) => Promise<string | ToolResult>
  isBuiltinTool?: (name: string) => boolean
  isInputTool?: (name: string) => boolean
  isAutoApprovedTool?: (name: string) => boolean
  isReadOnlyBuiltinTool?: (name: string) => boolean
  beforeInputTool?: () => void | Promise<void>
  requestApproval: (request: ApprovalRequest) => Promise<ApprovalDecision>
  emit: (event: ChatEvent) => void
  saveConversation: (conversation: Conversation) => void
  maxToolResultChars: NumberSource
  toolTimeoutMs: NumberSource
  now?: () => number
  newId?: () => string
}

function resolveNumber(source: NumberSource): number {
  return typeof source === 'function' ? source() : source
}

export function truncateToolResult(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}\n…[结果已截断，原始长度 ${text.length} 字符]`
}

function displayNameFor(namespaced: string): { displayName: string; server: string } {
  const parsed = parseNamespacedToolName(namespaced)
  if (!parsed) return { displayName: namespaced, server: 'unknown' }
  return { displayName: `${parsed.server}/${parsed.tool}`, server: parsed.server }
}

function parseArgs(raw: string): Record<string, unknown> {
  const text = (raw || '').trim()
  if (!text) return {}
  const parsed: unknown = JSON.parse(text)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('工具参数必须是 JSON 对象')
  }
  return parsed as Record<string, unknown>
}

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error('aborted'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(new Error('aborted'))
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      }
    )
  })
}

export class AgentRuntime {
  private readonly deps: AgentDeps
  private controller: AbortController | null = null
  private activeConversationId: string | null = null
  private readonly autoApproved = new Map<string, Set<string>>()
  private readonly autoApproveAll = new Set<string>()
  private readonly statusListeners = new Set<(state: AgentRunState) => void>()
  private state: AgentRunState = {
    running: false,
    text: '',
    step: 0,
    maxSteps: 20,
    awaitingApproval: false
  }

  constructor(deps: AgentDeps) {
    this.deps = deps
  }

  isRunning(): boolean {
    return this.controller !== null
  }

  getActiveConversationId(): string | null {
    return this.activeConversationId
  }

  getState(): AgentRunState {
    return { ...this.state }
  }

  onStatusChange(listener: (state: AgentRunState) => void): () => void {
    this.statusListeners.add(listener)
    return () => this.statusListeners.delete(listener)
  }

  clearAutoApprovals(conversationId: string): void {
    this.autoApproved.delete(conversationId)
    this.autoApproveAll.delete(conversationId)
  }

  abort(): void {
    if (!this.controller) return
    this.setState({ text: '正在中止…' })
    this.controller.abort()
  }

  async run(
    conversation: Conversation,
    userText: string,
    images: ToolImage[] = [],
    files: FileAttachment[] = [],
    options: { mode?: ChatMode; thinkingLevel?: ThinkingLevel } = {}
  ): Promise<void> {
    const mode: ChatMode = options.mode === 'say' ? 'say' : 'do'
    const thinkingLevel: ThinkingLevel = options.thinkingLevel ?? 'medium'
    if (this.controller) throw new Error('已有任务在运行中，请先停止当前任务')
    const trimmedText = userText.trim()
    if (!trimmedText && images.length === 0 && files.length === 0) return

    const now = this.deps.now ?? Date.now
    const newId = this.deps.newId ?? randomUUID
    const profile = this.deps.getProfile()

    this.controller = new AbortController()
    const signal = this.controller.signal
    this.activeConversationId = conversation.id

    // 0 (or anything below 1) means "no step limit". The user can always stop
    // a run from the UI, so a long tool-calling task may continue as needed.
    const configuredSteps = profile?.maxSteps ?? 0
    const maxSteps = configuredSteps > 0 ? Math.floor(configuredSteps) : 0
    const stepLimit = maxSteps > 0 ? maxSteps : Number.POSITIVE_INFINITY
    this.setState({
      running: true,
      text: '正在思考…',
      step: 0,
      maxSteps,
      awaitingApproval: false
    })

    // Append the user message first so it is visible even if configuration is broken.
    const fileNote =
      files.length > 0
        ? '\n\n[用户附加的文件/文件夹]\n' +
          files
            .map((file) => `- ${file.path}${file.isDirectory ? '（文件夹）' : ''}`)
            .join('\n')
        : ''
    const userMessage: ChatMessage = {
      id: newId(),
      role: 'user',
      content: trimmedText,
      createdAt: now(),
      images: images.length > 0 ? images : undefined,
      files: files.length > 0 ? files : undefined
    }
    const isFirstUserMessage =
      conversation.messages.filter((m) => m.role === 'user').length === 0
    conversation.messages.push(userMessage)
    // Persist only the text: attached images are part of this request (and the
    // visible message), but keeping base64 in every request would bloat the
    // conversation and re-send all old screenshots on every turn.
    conversation.history.push({ role: 'user', content: trimmedText + fileNote })
    if (isFirstUserMessage || conversation.title === '新会话') {
      conversation.title = deriveTitle(trimmedText || (images.length > 0 ? '图片' : '文件'))
    }
    conversation.updatedAt = now()
    this.deps.saveConversation(conversation)
    this.emit({ type: 'user', conversationId: conversation.id, message: userMessage })

    // Tool screenshots are sent to the model as image parts, but their base64
    // data must not be written into the persisted conversation. Keep a
    // run-local copy of the history for every LLM request, replacing this
    // turn's user message with the image parts when attachments are present.
    const runHistory: LLMMessage[] = conversation.history.slice(0, -1)
    if (images.length > 0) {
      const parts: LLMContentPart[] = []
      if (trimmedText || fileNote) parts.push({ type: 'text', text: trimmedText + fileNote })
      for (const image of images) {
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${image.mimeType};base64,${image.data}` }
        })
      }
      runHistory.push({ role: 'user', content: parts })
    } else {
      runHistory.push({ role: 'user', content: trimmedText + fileNote })
    }
    const pushTool = (content: string, toolCallId: string): void => {
      const toolMessage: LLMMessage = {
        role: 'tool',
        content,
        tool_call_id: toolCallId
      }
      conversation.history.push(toolMessage)
      runHistory.push(toolMessage)
    }

    try {
      const agentBackend = this.deps.getAgentBackend?.()
      if (agentBackend) {
        await this.runAgentBackend(
          conversation,
          agentBackend,
          trimmedText,
          images,
          files,
          mode,
          thinkingLevel,
          now,
          signal
        )
        return
      }
      if (!profile || !profile.model.trim() || !profile.baseUrl.trim()) {
        this.fail(conversation, '请先在设置中填写 API Base URL 和模型名称')
        return
      }

      const builtinTools = this.deps.getBuiltinTools?.() ?? []
      // Say mode keeps read-only builtins available (screenshots, window lists,
      // sandbox inspection) but never exposes tools that change the computer.
      const tools =
        mode === 'do'
          ? [...this.deps.getTools(), ...builtinTools]
          : builtinTools.filter(
              (tool) => this.deps.isReadOnlyBuiltinTool?.(tool.function.name) ?? false
            )

      let systemContext = ''
      if (this.deps.getSystemContext) {
        try {
          systemContext = await this.deps.getSystemContext()
        } catch {
          systemContext = ''
        }
      }
      if (signal.aborted) {
        this.finalizeAbort(conversation, null, now)
        return
      }
      const modeNote =
        mode === 'say'
          ? '当前是 Say 模式：只进行对话和解释。可以调用读取类工具（截屏、窗口列表、沙箱查看），但绝不能修改电脑、文件或设置；需要改动时请先请用户切换到 Do 模式。'
          : ''
      const systemContent = [profile.systemPrompt.trim(), modeNote, systemContext.trim()]
        .filter(Boolean)
        .join('\n\n')

      for (let step = 1; step <= stepLimit; step += 1) {
        if (signal.aborted) {
          this.finalizeAbort(conversation, null, now)
          return
        }

        this.setState({ step, text: '正在思考…', awaitingApproval: false })

        const messages: LLMMessage[] = [
          ...(systemContent ? [{ role: 'system' as const, content: systemContent }] : []),
          ...runHistory
        ]

        let assistantMessage: ChatMessage | null = null
        let text = ''
        const toolAcc = new Map<number, { id: string; name: string; args: string }>()
        const dsml = new DsmlFilter()

        const ensureAssistant = (): ChatMessage => {
          if (!assistantMessage) {
            assistantMessage = {
              id: newId(),
              role: 'assistant',
              content: '',
              createdAt: now()
            }
            conversation.messages.push(assistantMessage)
            this.emit({
              type: 'assistant-start',
              conversationId: conversation.id,
              messageId: assistantMessage.id
            })
          }
          return assistantMessage
        }

        const appendVisible = (visible: string): void => {
          if (!visible) return
          const message = ensureAssistant()
          message.content += visible
          text += visible
          this.emit({
            type: 'assistant-delta',
            conversationId: conversation.id,
            messageId: message.id,
            delta: visible
          })
          this.setState({ text: '正在生成回复…' })
        }

        try {
          for await (const chunk of this.deps.streamChat({
            profile,
            messages,
            tools,
            reasoningEffort: thinkingLevel,
            signal
          })) {
            if (signal.aborted) break

            if (chunk.content) appendVisible(dsml.push(chunk.content))

            for (const delta of chunk.toolCallDeltas ?? []) {
              ensureAssistant()
              const acc = toolAcc.get(delta.index) ?? { id: '', name: '', args: '' }
              if (delta.id) acc.id = delta.id
              if (delta.name) acc.name = delta.name
              if (delta.argumentsDelta) acc.args += delta.argumentsDelta
              toolAcc.set(delta.index, acc)
            }
          }
        } catch (error) {
          if (signal.aborted) {
            this.finalizeAbort(conversation, assistantMessage, now)
            return
          }
          const message = error instanceof Error ? error.message : String(error)
          if (assistantMessage) {
            ;(assistantMessage as ChatMessage).error = message
            conversation.updatedAt = now()
            this.deps.saveConversation(conversation)
            this.emit({
              type: 'assistant-done',
              conversationId: conversation.id,
              message: assistantMessage
            })
          }
          this.fail(conversation, message)
          return
        }

        // Some providers stream native tool markup as plain text. Execute the
        // calls it contains instead of showing it to the user.
        appendVisible(dsml.flush())
        let dsmlIndex = 100000
        for (const call of dsml.takeCalls()) {
          ensureAssistant()
          toolAcc.set(dsmlIndex, {
            id: `call_${newId()}`,
            name: call.name,
            args: JSON.stringify(call.arguments)
          })
          dsmlIndex += 1
        }

        if (signal.aborted) {
          this.finalizeAbort(conversation, assistantMessage, now)
          return
        }

        // Tool call turn.
        if (toolAcc.size > 0) {
          const calls: LLMToolCall[] = [...toolAcc.entries()]
            .sort(([a], [b]) => a - b)
            .map(([, acc]) => ({
              id: acc.id || `call_${newId()}`,
              type: 'function' as const,
              function: { name: acc.name, arguments: acc.args || '{}' }
            }))

          const message = ensureAssistant()
          const records: ToolCallRecord[] = calls.map((call) => {
            const builtin = this.deps.isBuiltinTool?.(call.function.name) ?? false
            const { displayName, server } = builtin
              ? { displayName: call.function.name, server: 'QxAI' }
              : displayNameFor(call.function.name)
            return {
              id: call.id,
              name: call.function.name,
              displayName,
              server,
              args: {},
              status: 'pending'
            }
          })
          message.toolCalls = records
          const assistantTurn: LLMMessage = {
            role: 'assistant',
            content: text || null,
            tool_calls: calls
          }
          conversation.history.push(assistantTurn)
          runHistory.push(assistantTurn)
          conversation.updatedAt = now()
          this.deps.saveConversation(conversation)

          const pendingImages: { displayName: string; images: ToolImage[] }[] = []

          for (let index = 0; index < calls.length; index += 1) {
            const call = calls[index]
            const record = records[index]
            const { displayName } = record

            let args: Record<string, unknown>
            try {
              args = parseArgs(call.function.arguments)
            } catch (error) {
              const detail = error instanceof Error ? error.message : String(error)
              record.status = 'error'
              record.error = `工具参数解析失败：${detail}`
              this.emitTool(conversation.id, message, record)
              pushTool(
                `错误：工具 ${displayName} 的参数不是合法 JSON（${detail}）。请修正后重试。`,
                call.id
              )
              this.deps.saveConversation(conversation)
              continue
            }
            record.args = args

            this.setState({ text: `准备执行 ${displayName}…`, awaitingApproval: false })
            this.emitTool(conversation.id, message, record)

            const isBuiltin = this.deps.isBuiltinTool?.(record.name) ?? false
            const readOnlyBuiltin =
              isBuiltin && (this.deps.isReadOnlyBuiltinTool?.(record.name) ?? false)
            if (mode === 'say' && !readOnlyBuiltin) {
              record.status = 'error'
              record.error = 'Say 模式只允许读取类操作'
              this.emitTool(conversation.id, message, record)
              pushTool(
                `当前是 Say 模式，只允许截屏、窗口列表、沙箱查看等读取类工具；${displayName} 会修改电脑、文件或设置，已被阻止。请不要重试同一操作，直接回答用户；确实需要修改时，请提示用户切换到 Do 模式。`,
                call.id
              )
              this.deps.saveConversation(conversation)
              continue
            }
            const autoApprovedBuiltin =
              isBuiltin && (this.deps.isAutoApprovedTool?.(record.name) ?? false)
            const autoSet = this.autoApproved.get(conversation.id)
            let decision: ApprovalDecision = 'allow'
            if (
              !autoApprovedBuiltin &&
              !this.autoApproveAll.has(conversation.id) &&
              !autoSet?.has(record.name)
            ) {
              const request: ApprovalRequest = {
                id: newId(),
                conversationId: conversation.id,
                toolCallId: call.id,
                toolName: record.name,
                displayName,
                serverName: record.server,
                args
              }
              this.setState({ text: `等待确认：${displayName}`, awaitingApproval: true })
              this.emit({ type: 'approval-needed', conversationId: conversation.id, request })
              try {
                decision = await withAbort(this.deps.requestApproval(request), signal)
              } catch {
                if (signal.aborted) {
                  record.status = 'aborted'
                  this.emitTool(conversation.id, message, record)
                  pushTool('任务已被用户中止。', call.id)
                  this.finalizeAbort(conversation, message, now)
                  return
                }
                decision = 'deny'
              }
              this.setState({ awaitingApproval: false })

              if (decision === 'always') {
                // "Always" means every subsequent tool call in this conversation
                // is approved, not just this one tool.
                this.autoApproveAll.add(conversation.id)
                const set = this.autoApproved.get(conversation.id) ?? new Set<string>()
                set.add(record.name)
                this.autoApproved.set(conversation.id, set)
              }
            }

            if (signal.aborted) {
              record.status = 'aborted'
              this.emitTool(conversation.id, message, record)
              pushTool('任务已被用户中止。', call.id)
              this.finalizeAbort(conversation, message, now)
              return
            }

            if (decision === 'deny') {
              record.status = 'denied'
              this.emitTool(conversation.id, message, record)
              pushTool(
                `用户拒绝执行工具 ${displayName}。请不要重试同一操作，改为向用户说明或提出替代方案。`,
                call.id
              )
              this.deps.saveConversation(conversation)
              continue
            }

            if (isBuiltin && (this.deps.isInputTool?.(record.name) ?? false)) {
              // Move the always-on-top assistant out of the way before the
              // mouse/keyboard action lands on the user's current desktop.
              try {
                await this.deps.beforeInputTool?.()
              } catch {
                // Hiding the overlay is best-effort.
              }
              await new Promise((resolve) => setTimeout(resolve, 160))
              if (signal.aborted) {
                record.status = 'aborted'
                this.emitTool(conversation.id, message, record)
                pushTool('任务已被用户中止。', call.id)
                this.finalizeAbort(conversation, message, now)
                return
              }
            }

            record.status = 'running'
            this.setState({ text: `正在执行 ${displayName}…` })
            this.emitTool(conversation.id, message, record)

            const startedAt = now()
            try {
              const timeoutSignal = AbortSignal.any([
                signal,
                AbortSignal.timeout(resolveNumber(this.deps.toolTimeoutMs))
              ])
              const rawResult = isBuiltin
                ? await this.deps.callBuiltinTool?.(record.name, args, timeoutSignal)
                : await this.deps.callTool(record.name, args, timeoutSignal)
              if (rawResult === undefined) {
                throw new Error(`工具不可用：${record.name}`)
              }
              if (signal.aborted) throw new Error('aborted')

              const toolResult: ToolResult =
                typeof rawResult === 'string' ? { text: rawResult } : rawResult
              const images = (toolResult.images ?? [])
                .filter((image) => image.data && image.data.length <= 4_000_000)
                .slice(0, 3)
              const imageNote =
                images.length > 0 ? `\n[已附加 ${images.length} 张图片供模型查看]` : ''
              const truncated = truncateToolResult(
                (toolResult.text || '（工具未返回内容）') + imageNote,
                resolveNumber(this.deps.maxToolResultChars)
              )
              record.status = 'done'
              record.result = truncated
              record.durationMs = now() - startedAt
              this.emitTool(conversation.id, message, record)
              pushTool(truncated, call.id)
              if (images.length > 0) {
                pendingImages.push({ displayName, images })
              }
              this.deps.saveConversation(conversation)
            } catch (error) {
              if (signal.aborted) {
                record.status = 'aborted'
                this.emitTool(conversation.id, message, record)
                pushTool('任务已被用户中止。', call.id)
                this.finalizeAbort(conversation, message, now)
                return
              }
              const detail =
                error instanceof Error && error.name === 'TimeoutError'
                  ? `工具执行超时（${Math.round(resolveNumber(this.deps.toolTimeoutMs) / 1000)} 秒）`
                  : error instanceof Error
                    ? error.message
                    : String(error)
              record.status = 'error'
              record.error = detail
              record.durationMs = now() - startedAt
              this.emitTool(conversation.id, message, record)
              pushTool(`工具 ${displayName} 执行失败：${detail}`, call.id)
              this.deps.saveConversation(conversation)
            }
          }

          if (pendingImages.length > 0) {
            const allImages = pendingImages
              .flatMap((entry) => entry.images)
              .slice(0, 3)
            const labels = pendingImages
              .map((entry) => entry.displayName)
              .join('、')
            const parts: LLMContentPart[] = [
              {
                type: 'text',
                text: `工具 ${labels} 返回了 ${allImages.length} 张截图，请查看图片后继续。`
              },
              ...allImages.map(
                (image): LLMContentPart => ({
                  type: 'image_url',
                  image_url: {
                    url: `data:${image.mimeType};base64,${image.data}`,
                    detail: 'auto'
                  }
                })
              )
            ]
            runHistory.push({ role: 'user', content: parts })
          }

          conversation.updatedAt = now()
          this.deps.saveConversation(conversation)
          continue
        }

        // Plain assistant answer.
        if (!assistantMessage) {
          this.fail(conversation, '模型没有返回任何内容，请重试')
          return
        }
        const message = assistantMessage as ChatMessage
        const finalTurn: LLMMessage = { role: 'assistant', content: text }
        conversation.history.push(finalTurn)
        runHistory.push(finalTurn)
        conversation.updatedAt = now()
        this.deps.saveConversation(conversation)
        this.emit({ type: 'assistant-done', conversationId: conversation.id, message })
        this.setState({ text: '', running: false, awaitingApproval: false })
        this.emit({ type: 'status', conversationId: conversation.id, status: 'idle' })
        return
      }

      // Step limit reached (only possible when a finite limit is configured).
      conversation.updatedAt = now()
      this.deps.saveConversation(conversation)
      this.fail(
        conversation,
        maxSteps > 0
          ? `已达到最大步数（${maxSteps}），任务已暂停。`
          : '任务已暂停。'
      )
    } finally {
      this.controller = null
      this.activeConversationId = null
      if (this.state.running) {
        this.setState({ running: false, awaitingApproval: false })
      }
    }
  }

  private async runAgentBackend(
    conversation: Conversation,
    backend: AgentBackend,
    text: string,
    images: ToolImage[],
    files: FileAttachment[],
    mode: ChatMode,
    thinkingLevel: ThinkingLevel,
    now: () => number,
    signal: AbortSignal
  ): Promise<void> {
    const newId = this.deps.newId ?? randomUUID
    this.setState({
      running: true,
      text: 'Agent 正在思考…',
      step: 0,
      maxSteps: 0,
      awaitingApproval: false
    })
    const assistantMessage: ChatMessage = {
      id: newId(),
      role: 'assistant',
      content: '',
      createdAt: now()
    }
    conversation.messages.push(assistantMessage)
    this.emit({
      type: 'assistant-start',
      conversationId: conversation.id,
      messageId: assistantMessage.id
    })
    const toolCalls: ToolCallRecord[] = []
    const dsml = new DsmlFilter()
    try {
      for await (const chunk of backend.send({
        conversationId: conversation.id,
        text,
        images,
        files,
        mode,
        thinkingLevel,
        sandboxDir: this.deps.getSandboxPath?.() ?? undefined,
        signal
      })) {
        if (signal.aborted) {
          this.finalizeAbort(conversation, assistantMessage, now)
          return
        }
        if (chunk.text) {
          const visible = dsml.push(chunk.text)
          if (visible) {
            assistantMessage.content += visible
            this.emit({
              type: 'assistant-delta',
              conversationId: conversation.id,
              messageId: assistantMessage.id,
              delta: visible
            })
            this.setState({ text: 'Agent 正在回复…' })
          }
        }
        if (chunk.tool) {
          const record: ToolCallRecord = {
            id: newId(),
            name: chunk.tool.name,
            displayName: chunk.tool.displayName,
            server: chunk.tool.server,
            args: chunk.tool.args,
            status: chunk.tool.status,
            result: chunk.tool.result,
            error: chunk.tool.error
          }
          toolCalls.push(record)
          assistantMessage.toolCalls = toolCalls
          this.emit({
            type: 'tool-update',
            conversationId: conversation.id,
            messageId: assistantMessage.id,
            toolCall: record
          })
        }
      }
      const tail = dsml.flush()
      if (tail) {
        assistantMessage.content += tail
        this.emit({
          type: 'assistant-delta',
          conversationId: conversation.id,
          messageId: assistantMessage.id,
          delta: tail
        })
      }
      // Agent backends execute their own tools; leaked markup is stripped but
      // must not be replayed as QxAI tool calls here.
      dsml.takeCalls()
      if (toolCalls.length > 0) assistantMessage.toolCalls = toolCalls
      conversation.history.push({ role: 'assistant', content: assistantMessage.content })
      conversation.updatedAt = now()
      this.deps.saveConversation(conversation)
      this.emit({
        type: 'assistant-done',
        conversationId: conversation.id,
        message: assistantMessage
      })
      this.setState({ running: false, awaitingApproval: false, text: '' })
      this.emit({ type: 'status', conversationId: conversation.id, status: 'idle' })
    } catch (error) {
      if (signal.aborted) {
        this.finalizeAbort(conversation, assistantMessage, now)
        return
      }
      const message = error instanceof Error ? error.message : String(error)
      assistantMessage.error = message
      conversation.updatedAt = now()
      this.deps.saveConversation(conversation)
      this.emit({
        type: 'assistant-done',
        conversationId: conversation.id,
        message: assistantMessage
      })
      this.fail(conversation, message)
    }
  }

  private fail(conversation: Conversation, message: string): void {
    conversation.updatedAt = (this.deps.now ?? Date.now)()
    this.deps.saveConversation(conversation)
    this.emit({ type: 'error', conversationId: conversation.id, message, retryable: true })
    this.setState({ running: false, awaitingApproval: false, text: '' })
    this.emit({ type: 'status', conversationId: conversation.id, status: 'error', detail: message })
  }

  private finalizeAbort(
    conversation: Conversation,
    assistantMessage: ChatMessage | null,
    now: () => number
  ): void {
    if (assistantMessage && (assistantMessage.content || assistantMessage.toolCalls?.length)) {
      assistantMessage.aborted = true
      conversation.updatedAt = now()
      this.deps.saveConversation(conversation)
      this.emit({
        type: 'assistant-done',
        conversationId: conversation.id,
        message: assistantMessage
      })
    }
    this.setState({ running: false, awaitingApproval: false, text: '' })
    this.emit({ type: 'status', conversationId: conversation.id, status: 'aborted' })
  }

  private emitTool(conversationId: string, message: ChatMessage, toolCall: ToolCallRecord): void {
    this.emit({
      type: 'tool-update',
      conversationId,
      messageId: message.id,
      toolCall: { ...toolCall, args: { ...toolCall.args } }
    })
  }

  private emit(event: ChatEvent): void {
    this.deps.emit(event)
  }

  private setState(partial: Partial<AgentRunState>): void {
    this.state = { ...this.state, ...partial }
    for (const listener of this.statusListeners) {
      listener({ ...this.state })
    }
  }
}
