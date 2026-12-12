import type {
  ApiProfile,
  ThinkingLevel,
  LLMMessage,
  OpenAITool,
  TestResult
} from '@shared/types'
import { normalizeChatCompletionsUrl } from './baseUrl'
import { SSEDecoder } from './sse'

export class LLMError extends Error {
  readonly status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'LLMError'
    this.status = status
  }
}

export interface ToolCallDelta {
  index: number
  id?: string
  name?: string
  argumentsDelta?: string
}

export interface ChatChunk {
  content?: string
  toolCallDeltas?: ToolCallDelta[]
  finishReason?: string | null
}

export interface StreamChatOptions {
  profile: ApiProfile
  messages: LLMMessage[]
  tools?: OpenAITool[]
  reasoningEffort?: ThinkingLevel
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

function buildHeaders(profile: ApiProfile): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream'
  }
  if (profile.apiKey) headers.Authorization = `Bearer ${profile.apiKey}`
  return headers
}

async function extractErrorMessage(response: Response): Promise<string> {
  let text = ''
  try {
    text = await response.text()
  } catch {
    return `HTTP ${response.status}`
  }
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string }
    const message = parsed.error?.message || parsed.message
    if (message) return message
  } catch {
    // Not JSON; fall through.
  }
  return text.slice(0, 500) || `HTTP ${response.status}`
}

function parseChoicesDelta(payload: unknown): ChatChunk | null {
  const data = payload as {
    choices?: {
      delta?: {
        content?: string | null
        tool_calls?: {
          index?: number
          id?: string
          function?: { name?: string; arguments?: string }
        }[]
      }
      finish_reason?: string | null
    }[]
  }
  const choice = data?.choices?.[0]
  if (!choice) return null

  const chunk: ChatChunk = {}
  const content = choice.delta?.content
  if (typeof content === 'string' && content.length > 0) chunk.content = content

  const toolCalls = choice.delta?.tool_calls
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    chunk.toolCallDeltas = toolCalls
      .filter((call) => call && typeof call.index === 'number')
      .map((call) => ({
        index: call.index as number,
        id: call.id,
        name: call.function?.name,
        argumentsDelta: call.function?.arguments
      }))
  }

  if (choice.finish_reason !== undefined) chunk.finishReason = choice.finish_reason
  if (!chunk.content && !chunk.toolCallDeltas && chunk.finishReason === undefined) return null
  return chunk
}

export async function* streamChatCompletion(
  options: StreamChatOptions
): AsyncGenerator<ChatChunk> {
  const { profile, messages, tools, signal } = options
  const fetchImpl = options.fetchImpl ?? fetch
  const url = normalizeChatCompletionsUrl(profile.baseUrl)
  if (!url) throw new LLMError('请先在设置中填写 API Base URL')
  if (!profile.model) throw new LLMError('请先在设置中填写模型名称')

  const body: Record<string, unknown> = {
    model: profile.model,
    messages,
    stream: true,
    temperature: profile.temperature
  }
  if (tools && tools.length > 0) body.tools = tools
  if (options.reasoningEffort) body.reasoning_effort = options.reasoningEffort

  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: buildHeaders(profile),
      body: JSON.stringify(body),
      signal
    })
  } catch (error) {
    if (isAbortError(error)) return
    throw new LLMError(`网络请求失败：${describeError(error)}`)
  }

  if (!response.ok) {
    let detail = await extractErrorMessage(response)
    // Some OpenAI-compatible servers reject unknown reasoning_effort instead of
    // ignoring it. Retry once without the field so chatting keeps working.
    if (
      options.reasoningEffort &&
      (response.status === 400 || response.status === 422) &&
      /reasoning/i.test(detail)
    ) {
      const retryBody = { ...body }
      delete retryBody.reasoning_effort
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: buildHeaders(profile),
          body: JSON.stringify(retryBody),
          signal
        })
      } catch (error) {
        if (isAbortError(error)) return
        throw new LLMError(`网络请求失败：${describeError(error)}`)
      }
      if (!response.ok) {
        detail = await extractErrorMessage(response)
        throw new LLMError(`API 请求失败（HTTP ${response.status}）：${detail}`, response.status)
      }
    } else {
      throw new LLMError(`API 请求失败（HTTP ${response.status}）：${detail}`, response.status)
    }
  }
  if (!response.body) throw new LLMError('API 返回了空响应体')

  const decoder = new SSEDecoder()
  const reader = response.body.getReader()

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const messagesOut = decoder.push(value)
      for (const message of messagesOut) {
        if (message.data === '[DONE]') return
        let payload: unknown
        try {
          payload = JSON.parse(message.data)
        } catch {
          continue
        }
        const chunk = parseChoicesDelta(payload)
        if (chunk) yield chunk
      }
    }
    for (const message of decoder.flush()) {
      if (message.data === '[DONE]') return
      try {
        const chunk = parseChoicesDelta(JSON.parse(message.data))
        if (chunk) yield chunk
      } catch {
        // Ignore trailing garbage.
      }
    }
  } catch (error) {
    if (isAbortError(error)) return
    throw new LLMError(`读取响应流失败：${describeError(error)}`)
  } finally {
    try {
      await reader.cancel()
    } catch {
      // Reader may already be closed.
    }
  }
}

export async function testProfile(
  profile: ApiProfile,
  fetchImpl: typeof fetch = fetch
): Promise<TestResult> {
  if (!profile.model.trim()) return { ok: false, message: '请先填写模型名称' }
  const url = normalizeChatCompletionsUrl(profile.baseUrl)
  if (!url) return { ok: false, message: '请先填写 Base URL' }

  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: buildHeaders(profile),
      body: JSON.stringify({
        model: profile.model,
        messages: [{ role: 'user', content: '请回复 pong' }],
        max_tokens: 16,
        temperature: 0,
        stream: false
      }),
      signal: AbortSignal.timeout(25000)
    })
    if (!response.ok) {
      const detail = await extractErrorMessage(response)
      return { ok: false, message: `连接失败（HTTP ${response.status}）：${detail}` }
    }
    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const reply = data.choices?.[0]?.message?.content?.trim() ?? ''
    return {
      ok: true,
      message: reply
        ? `连接成功，模型回复：${reply.slice(0, 80)}`
        : '连接成功（模型未返回文本内容）'
    }
  } catch (error) {
    if (isAbortError(error)) return { ok: false, message: '连接超时，请检查 Base URL 与网络' }
    return { ok: false, message: `连接失败：${describeError(error)}` }
  }
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError' || error.message.includes('aborted'))
  )
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause
    if (cause instanceof Error) return `${error.message} (${cause.message})`
    return error.message
  }
  return String(error)
}
