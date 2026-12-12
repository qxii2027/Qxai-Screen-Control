import { describe, expect, it } from 'vitest'
import { AgentRuntime, type AgentDeps } from '../../src/main/agent/runtime'
import type {
  ApiProfile,
  ApprovalDecision,
  ApprovalRequest,
  ChatEvent,
  ChatMessage,
  Conversation,
  LLMMessage,
  OpenAITool
} from '../../src/shared/types'
import type { ChatChunk } from '../../src/main/llm/client'

const profile: ApiProfile = {
  id: 'p',
  name: 'p',
  baseUrl: 'http://localhost/v1',
  model: 'test',
  apiKey: 'k',
  temperature: 0.5,
  systemPrompt: '你是助手',
  maxSteps: 20
}

function makeConversation(): Conversation {
  return {
    id: 'c1',
    title: '新会话',
    createdAt: 1,
    updatedAt: 1,
    messages: [],
    history: []
  }
}

function toolCallChunk(id: string, name: string, args: string): ChatChunk[] {
  return [
    {
      toolCallDeltas: [{ index: 0, id, name, argumentsDelta: '' }]
    },
    {
      toolCallDeltas: [{ index: 0, argumentsDelta: args }]
    },
    { finishReason: 'tool_calls' }
  ]
}

interface Harness {
  runtime: AgentRuntime
  events: ChatEvent[]
  approvals: ApprovalRequest[]
  calls: { name: string; args: Record<string, unknown> }[]
  saved: Conversation[]
  builtinCalls: { name: string; args: Record<string, unknown> }[]
  streamCalls: LLMMessage[][]
  toolsOffered: OpenAITool[][]
  conversation: Conversation
}

function makeHarness(options: {
  responses: ChatChunk[][]
  approval?: (req: ApprovalRequest) => ApprovalDecision | Promise<ApprovalDecision>
  callTool?: (name: string, args: Record<string, unknown>) => Promise<string | import('../../src/shared/types').ToolResult>
  profile?: Partial<ApiProfile>
  maxToolResultChars?: number
  tools?: OpenAITool[]
  systemContext?: string
  agentBackend?: import('../../src/main/agentBackend/types').AgentBackend
  builtin?: {
    tools?: OpenAITool[]
    names: string[]
    autoApproved?: (name: string) => boolean
    readOnly?: (name: string) => boolean
    call?: (name: string, args: Record<string, unknown>) => Promise<string | import('../../src/shared/types').ToolResult>
  }
}): Harness {
  const events: ChatEvent[] = []
  const approvals: ApprovalRequest[] = []
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const builtinCalls: { name: string; args: Record<string, unknown> }[] = []
  const saved: Conversation[] = []
  const streamCalls: LLMMessage[][] = []
  const toolsOffered: OpenAITool[][] = []
  const conversation = makeConversation()
  let responseIndex = 0

  const deps: AgentDeps = {
    streamChat: async function* (opts) {
      streamCalls.push(opts.messages)
      toolsOffered.push(opts.tools)
      const response = options.responses[Math.min(responseIndex, options.responses.length - 1)]
      responseIndex += 1
      for (const chunk of response) {
        if (opts.signal.aborted) return
        yield chunk
      }
    },
    getProfile: () => ({ ...profile, ...options.profile }),
    getAgentBackend: () => options.agentBackend ?? null,
    getTools: () => options.tools ?? [],
    getSystemContext: options.systemContext
      ? async () => options.systemContext as string
      : undefined,
    callTool: async (name, args) => {
      calls.push({ name, args })
      if (options.callTool) return options.callTool(name, args)
      return 'tool-ok'
    },
    getBuiltinTools: options.builtin ? () => options.builtin?.tools ?? [] : undefined,
    callBuiltinTool: options.builtin
      ? async (name, args) => {
          builtinCalls.push({ name, args })
          return options.builtin?.call ? options.builtin.call(name, args) : 'builtin-ok'
        }
      : undefined,
    isBuiltinTool: options.builtin ? (name) => options.builtin?.names.includes(name) ?? false : undefined,
    isAutoApprovedTool: options.builtin?.autoApproved,
    isReadOnlyBuiltinTool: options.builtin?.readOnly,
    requestApproval: async (req) => {
      approvals.push(req)
      return options.approval ? options.approval(req) : 'allow'
    },
    emit: (event) => events.push(event),
    saveConversation: (c) => saved.push(structuredClone(c)),
    maxToolResultChars: options.maxToolResultChars ?? 40000,
    toolTimeoutMs: 5000
  }

  return {
    runtime: new AgentRuntime(deps),
    events,
    approvals,
    calls,
    builtinCalls,
    saved,
    streamCalls,
    toolsOffered,
    conversation
  }
}

describe('AgentRuntime', () => {
  it('streams a plain text reply', async () => {
    const h = makeHarness({
      responses: [[{ content: '你好' }, { content: '！', finishReason: 'stop' }]]
    })
    await h.runtime.run(h.conversation, 'hi')

    const types = h.events.map((e) => e.type)
    expect(types).toContain('user')
    expect(types).toContain('assistant-start')
    expect(types).toContain('assistant-done')
    expect(h.events.filter((e) => e.type === 'status').at(-1)).toMatchObject({
      status: 'idle'
    })

    expect(h.conversation.history).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: '你好！' }
    ])
    expect(h.conversation.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(h.conversation.messages[1].content).toBe('你好！')
    expect(h.conversation.title).toBe('hi')
    expect(h.streamCalls[0][0]).toEqual({ role: 'system', content: '你是助手' })
  })

  it('sends screenshot images to the model without persisting base64', async () => {
    const h = makeHarness({
      responses: [
        toolCallChunk('call_shot', 'agent_capture_screen', '{}'),
        [{ content: '我看到了屏幕', finishReason: 'stop' }]
      ],
      callTool: async () => ({
        text: '已截取当前桌面屏幕。',
        images: [{ mimeType: 'image/jpeg', data: 'ZmFrZS1pbWFnZQ==' }]
      })
    })
    await h.runtime.run(h.conversation, '看看屏幕')

    const secondCall = h.streamCalls[1]
    const imageMessage = secondCall.find(
      (message) => message.role === 'user' && Array.isArray(message.content)
    )
    expect(imageMessage).toBeTruthy()
    const parts = (imageMessage as { content: import('../../src/shared/types').LLMContentPart[] })
      .content
    expect(
      parts.some(
        (part) =>
          part.type === 'image_url' &&
          part.image_url.url.startsWith('data:image/jpeg;base64,ZmFrZS1pbWFnZQ==')
      )
    ).toBe(true)

    // The base64 payload stays in the run-local history only.
    expect(JSON.stringify(h.conversation.history)).not.toContain('ZmFrZS1pbWFnZQ==')
    const toolMessage = h.conversation.history.find((message) => message.role === 'tool')
    expect(String(toolMessage?.content)).toContain('已附加 1 张图片')
  })

  it('includes the current desktop context in the system message', async () => {
    const h = makeHarness({
      responses: [[{ content: 'ok', finishReason: 'stop' }]],
      systemContext: '【当前桌面上下文】\n- chrome：测试窗口'
    })
    await h.runtime.run(h.conversation, 'hi')

    const systemMessage = h.streamCalls[0][0]
    const content = String(systemMessage.content ?? '')
    expect(systemMessage.role).toBe('system')
    expect(content).toContain('你是助手')
    expect(content).toContain('当前桌面上下文')
    expect(content).toContain('chrome：测试窗口')
  })

  it('executes a tool call and continues to the final answer', async () => {
    const h = makeHarness({
      responses: [
        toolCallChunk('call_1', 'mcp__srv__do', '{"x":1}'),
        [{ content: '完成', finishReason: 'stop' }]
      ]
    })
    await h.runtime.run(h.conversation, '帮我做')

    expect(h.approvals).toHaveLength(1)
    expect(h.approvals[0]).toMatchObject({
      toolName: 'mcp__srv__do',
      displayName: 'srv/do',
      serverName: 'srv',
      args: { x: 1 }
    })
    expect(h.calls).toEqual([{ name: 'mcp__srv__do', args: { x: 1 } }])
    expect(h.conversation.history).toEqual([
      { role: 'user', content: '帮我做' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'call_1', type: 'function', function: { name: 'mcp__srv__do', arguments: '{"x":1}' } }
        ]
      },
      { role: 'tool', content: 'tool-ok', tool_call_id: 'call_1' },
      { role: 'assistant', content: '完成' }
    ])
    const toolEvent = h.events.find(
      (e) => e.type === 'tool-update' && (e.toolCall.status === 'done')
    )
    expect(toolEvent).toBeTruthy()
    expect(h.runtime.isRunning()).toBe(false)
  })

  it('does not call the tool when the user denies it', async () => {
    const h = makeHarness({
      approval: () => 'deny',
      responses: [
        toolCallChunk('call_1', 'mcp__srv__do', '{}'),
        [{ content: '好的，我不执行', finishReason: 'stop' }]
      ]
    })
    await h.runtime.run(h.conversation, 'do it')

    expect(h.calls).toHaveLength(0)
    const toolMessage = h.conversation.history.find((m) => m.role === 'tool')
    expect(toolMessage?.content).toContain('拒绝')
    expect(h.conversation.history.at(-1)).toEqual({ role: 'assistant', content: '好的，我不执行' })
  })

  it('"always" auto-approves every tool in the conversation', async () => {
    const h = makeHarness({
      approval: () => 'always',
      responses: [
        toolCallChunk('call_1', 'mcp__srv__first_tool', '{}'),
        toolCallChunk('call_2', 'mcp__srv__second_tool', '{}'),
        [{ content: 'done', finishReason: 'stop' }]
      ]
    })
    await h.runtime.run(h.conversation, 'twice')

    expect(h.approvals).toHaveLength(1)
    expect(h.calls.map((call) => call.name)).toEqual([
      'mcp__srv__first_tool',
      'mcp__srv__second_tool'
    ])
  })

  it('feeds tool errors back to the model and keeps going', async () => {
    const h = makeHarness({
      callTool: async () => {
        throw new Error('boom')
      },
      responses: [
        toolCallChunk('call_1', 'mcp__srv__do', '{}'),
        [{ content: '工具失败了', finishReason: 'stop' }]
      ]
    })
    await h.runtime.run(h.conversation, 'go')

    const toolMessage = h.conversation.history.find((m) => m.role === 'tool')
    expect(toolMessage?.content).toContain('boom')
    expect(h.conversation.history.at(-1)).toEqual({ role: 'assistant', content: '工具失败了' })
  })

  it('reports invalid tool arguments without calling the tool', async () => {
    const h = makeHarness({
      responses: [
        toolCallChunk('call_1', 'mcp__srv__do', '{bad json'),
        [{ content: '参数错了', finishReason: 'stop' }]
      ]
    })
    await h.runtime.run(h.conversation, 'go')

    expect(h.calls).toHaveLength(0)
    const toolMessage = h.conversation.history.find((m) => m.role === 'tool')
    expect(toolMessage?.content).toContain('JSON')
  })

  it('aborts mid-stream and preserves partial text', async () => {
    const events: ChatEvent[] = []
    const conversation = makeConversation()
    let first = true
    const runtime = new AgentRuntime({
      streamChat: async function* (opts) {
        yield { content: '部分' }
        if (first) {
          first = false
          runtime.abort()
        }
        if (opts.signal.aborted) return
        yield { content: '不应出现' }
      },
      getProfile: () => profile,
      getTools: () => [],
      callTool: async () => '',
      requestApproval: async () => 'allow',
      emit: (e) => events.push(e),
      saveConversation: () => undefined,
      maxToolResultChars: 40000,
      toolTimeoutMs: 5000
    })

    await runtime.run(conversation, 'hi')
    expect(events.some((e) => e.type === 'status' && e.status === 'aborted')).toBe(true)
    const assistant = conversation.messages.find((m) => m.role === 'assistant') as ChatMessage
    expect(assistant.content).toBe('部分')
    expect(assistant.aborted).toBe(true)
    expect(assistant.content).not.toContain('不应出现')
    expect(runtime.isRunning()).toBe(false)
  })

  it('stops after the maximum number of steps', async () => {
    const h = makeHarness({
      profile: { maxSteps: 2 },
      responses: [toolCallChunk('call_1', 'mcp__srv__do', '{}')]
    })
    await h.runtime.run(h.conversation, 'loop')

    expect(h.streamCalls).toHaveLength(2)
    expect(h.events.some((e) => e.type === 'error' && e.message.includes('最大'))).toBe(true)
  })

  it('allows more than 20 steps when the limit is 0', async () => {
    const responses = Array.from({ length: 25 }, () =>
      toolCallChunk('call_x', 'mcp__srv__do', '{}')
    )
    responses.push([{ content: '完成了', finishReason: 'stop' }])
    const h = makeHarness({ profile: { maxSteps: 0 }, responses })
    await h.runtime.run(h.conversation, 'long task')

    expect(h.streamCalls).toHaveLength(26)
    expect(h.events.some((e) => e.type === 'error')).toBe(false)
    expect(h.events.filter((e) => e.type === 'status').at(-1)).toMatchObject({ status: 'idle' })
  })

  it('sends attached images with the current request but persists only text', async () => {
    const h = makeHarness({ responses: [[{ content: '看到了', finishReason: 'stop' }]] })
    const images = [{ mimeType: 'image/jpeg', data: 'ZmFrZQ==' }]
    await h.runtime.run(h.conversation, '看图', images)

    const firstCall = h.streamCalls[0]
    const userMessage = firstCall.find((message) => message.role === 'user')
    expect(Array.isArray(userMessage?.content)).toBe(true)
    const parts = userMessage?.content as { type: string }[]
    expect(parts[0]).toMatchObject({ type: 'text', text: '看图' })
    expect(parts[1]).toMatchObject({ type: 'image_url' })
    expect(h.conversation.messages[0].images).toEqual(images)
    expect(h.conversation.history[0]).toEqual({ role: 'user', content: '看图' })
  })

  it('allows an image-only message', async () => {
    const h = makeHarness({ responses: [[{ content: '收到', finishReason: 'stop' }]] })
    await h.runtime.run(h.conversation, '', [{ mimeType: 'image/png', data: 'ZmFrZQ==' }])
    expect(h.conversation.messages[0].content).toBe('')
    expect(h.conversation.messages[0].images).toHaveLength(1)
    expect(h.streamCalls).toHaveLength(1)
  })

  it('routes a run through an external agent backend', async () => {
    const backend = {
      provider: 'opencode' as const,
      start: async () => undefined,
      stop: () => undefined,
      status: () => ({
        provider: 'opencode' as const,
        state: 'ready' as const,
        detail: '',
        logs: []
      }),
      async *send() {
        yield { text: '你好' }
        yield {
          tool: {
            name: 'opencode.read',
            displayName: 'read',
            server: 'opencode',
            args: { path: 'a.txt' },
            status: 'done' as const,
            result: 'ok'
          }
        }
        yield { text: '！' }
      }
    }
    const h = makeHarness({ responses: [], agentBackend: backend })
    await h.runtime.run(h.conversation, 'hi')

    const assistant = h.conversation.messages.find((message) => message.role === 'assistant')
    expect(assistant?.content).toBe('你好！')
    expect(assistant?.toolCalls).toHaveLength(1)
    expect(h.events.some((event) => event.type === 'assistant-delta')).toBe(true)
    expect(h.events.some((event) => event.type === 'tool-update')).toBe(true)
    expect(h.events.filter((event) => event.type === 'status').at(-1)).toMatchObject({
      status: 'idle'
    })
  })

  it('truncates long tool results', async () => {
    const h = makeHarness({
      maxToolResultChars: 10,
      callTool: async () => 'x'.repeat(100),
      responses: [
        toolCallChunk('call_1', 'mcp__srv__do', '{}'),
        [{ content: 'ok', finishReason: 'stop' }]
      ]
    })
    await h.runtime.run(h.conversation, 'go')

    const toolMessage = h.conversation.history.find((m) => m.role === 'tool')
    expect(toolMessage?.content.startsWith('x'.repeat(10))).toBe(true)
    expect(toolMessage?.content).toContain('截断')
    expect((toolMessage?.content ?? '').length).toBeLessThan(40)
  })

  it('reports missing api configuration as an error', async () => {
    const h = makeHarness({ responses: [[{ content: 'x' }]], profile: { model: '' } })
    await h.runtime.run(h.conversation, 'hi')
    expect(h.events.some((e) => e.type === 'error')).toBe(true)
    expect(h.runtime.isRunning()).toBe(false)
  })

  it('cannot start a second task while running', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const events: ChatEvent[] = []
    const conversation = makeConversation()
    const runtime = new AgentRuntime({
      streamChat: async function* () {
        await gate
        yield { content: 'ok', finishReason: 'stop' }
      },
      getProfile: () => profile,
      getTools: () => [],
      callTool: async () => '',
      requestApproval: async () => 'allow',
      emit: (e) => events.push(e),
      saveConversation: () => undefined,
      maxToolResultChars: 40000,
      toolTimeoutMs: 5000
    })

    const firstRun = runtime.run(conversation, 'one')
    await expect(runtime.run(makeConversation(), 'two')).rejects.toThrow(/运行中/)
    release()
    await firstRun
  })

  it('runs auto-approved sandbox tools without asking for approval', async () => {
    const h = makeHarness({
      responses: [
        toolCallChunk('call_sandbox', 'sandbox_status', '{}'),
        [{ content: '好的', finishReason: 'stop' }]
      ],
      builtin: {
        names: ['sandbox_status'],
        autoApproved: (name) => name === 'sandbox_status',
        call: async () => '沙箱当前为空。'
      }
    })

    await h.runtime.run(h.conversation, '看看沙箱')
    expect(h.approvals).toHaveLength(0)
    expect(h.builtinCalls).toEqual([{ name: 'sandbox_status', args: {} }])
    const toolMessage = h.conversation.history.find((message) => message.role === 'tool')
    expect(String(toolMessage?.content)).toContain('沙箱')
  })

  it('say mode only offers read-only builtins and refuses write tools', async () => {
    const h = makeHarness({
      responses: [
        toolCallChunk('call_click', 'agent_click', '{"x":0.5,"y":0.5}'),
        [{ content: '好的，我不会动鼠标。', finishReason: 'stop' }]
      ],
      builtin: {
        tools: [
          {
            type: 'function',
            function: {
              name: 'agent_click',
              description: 'click',
              parameters: { type: 'object', properties: {} }
            }
          }
        ],
        names: ['agent_click'],
        autoApproved: () => true,
        readOnly: () => false,
        call: async () => '不应该执行'
      }
    })

    await h.runtime.run(h.conversation, '点一下', [], [], { mode: 'say', thinkingLevel: 'medium' })
    expect(h.toolsOffered[0]).toEqual([])
    expect(h.builtinCalls).toEqual([])
    const toolUpdates = h.events.filter((event) => event.type === 'tool-update')
    const lastTool = toolUpdates.at(-1)
    expect(lastTool && lastTool.type === 'tool-update' ? lastTool.toolCall.status : '').toBe(
      'error'
    )
    const toolMessage = h.conversation.history.find((message) => message.role === 'tool')
    expect(String(toolMessage?.content)).toContain('Say 模式')
  })

  it('say mode still allows read-only tools', async () => {
    const h = makeHarness({
      responses: [
        toolCallChunk('call_list', 'agent_list_desktops', '{}'),
        [{ content: '桌面上有这些窗口。', finishReason: 'stop' }]
      ],
      builtin: {
        tools: [
          {
            type: 'function',
            function: {
              name: 'agent_list_desktops',
              description: 'list',
              parameters: { type: 'object', properties: {} }
            }
          }
        ],
        names: ['agent_list_desktops'],
        autoApproved: () => true,
        readOnly: () => true,
        call: async () => 'desktop-ok'
      }
    })

    await h.runtime.run(h.conversation, '看看窗口', [], [], {
      mode: 'say',
      thinkingLevel: 'medium'
    })
    expect(h.toolsOffered[0]?.map((tool) => tool.function.name)).toEqual(['agent_list_desktops'])
    expect(h.builtinCalls).toEqual([{ name: 'agent_list_desktops', args: {} }])
  })

  it('executes tool calls leaked as DSML markup instead of showing them', async () => {
    const markup = `<｜｜DSML｜｜ calls>
<｜｜DSML｜｜ invoke name="agent_list_desktops">
</｜｜DSML｜｜ invoke>
</｜｜DSML｜｜ calls>`
    const h = makeHarness({
      responses: [
        [{ content: `我来看一下。\n${markup}\n`, finishReason: 'stop' }],
        [{ content: '看完了。', finishReason: 'stop' }]
      ],
      builtin: {
        tools: [
          {
            type: 'function',
            function: {
              name: 'agent_list_desktops',
              description: 'list',
              parameters: { type: 'object', properties: {} }
            }
          }
        ],
        names: ['agent_list_desktops'],
        autoApproved: () => true,
        readOnly: () => true,
        call: async () => 'desktop-ok'
      }
    })

    await h.runtime.run(h.conversation, '看看窗口')
    const deltas = h.events
      .filter((event) => event.type === 'assistant-delta')
      .map((event) => (event.type === 'assistant-delta' ? event.delta : ''))
      .join('')
    expect(deltas).not.toContain('DSML')
    expect(h.builtinCalls).toEqual([{ name: 'agent_list_desktops', args: {} }])
    const toolTurn = h.conversation.history.find(
      (message) => message.role === 'assistant' && 'tool_calls' in message && message.tool_calls
    )
    expect(
      toolTurn && 'tool_calls' in toolTurn ? toolTurn.tool_calls?.[0]?.function.name : ''
    ).toBe('agent_list_desktops')
  })

  it('blocks a write tool leaked as DSML markup in say mode', async () => {
    const markup = `<｜｜DSML｜｜ calls>
<｜｜DSML｜｜ invoke name="agent_click">
<｜｜DSML｜｜ parameter name="x" string="false">0.4</｜｜DSML｜｜ parameter>
<｜｜DSML｜｜ parameter name="y" string="false">0.902</｜｜DSML｜｜ parameter>
</｜｜DSML｜｜ invoke>
</｜｜DSML｜｜ calls>`
    const h = makeHarness({
      responses: [
        [{ content: markup, finishReason: 'stop' }],
        [{ content: 'Say 模式不会操作鼠标。', finishReason: 'stop' }]
      ],
      builtin: {
        tools: [
          {
            type: 'function',
            function: {
              name: 'agent_click',
              description: 'click',
              parameters: { type: 'object', properties: {} }
            }
          }
        ],
        names: ['agent_click'],
        autoApproved: () => true,
        readOnly: () => false,
        call: async () => '不应该执行'
      }
    })

    await h.runtime.run(h.conversation, '点一下', [], [], { mode: 'say', thinkingLevel: 'medium' })
    const deltas = h.events
      .filter((event) => event.type === 'assistant-delta')
      .map((event) => (event.type === 'assistant-delta' ? event.delta : ''))
      .join('')
    expect(deltas).not.toContain('DSML')
    expect(h.builtinCalls).toEqual([])
    const toolUpdates = h.events.filter((event) => event.type === 'tool-update')
    const lastTool = toolUpdates.at(-1)
    expect(lastTool && lastTool.type === 'tool-update' ? lastTool.toolCall.status : '').toBe(
      'error'
    )
  })
})
