import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  ApiProfile,
  ChatEvent,
  Conversation,
  ToolFlow,
  ToolResult,
  ToolsRunState
} from '../../src/shared/types'
import type { InputAction } from '../../src/main/agent/inputControl'
import type { ChatChunk, StreamChatOptions } from '../../src/main/llm/client'
import { ConversationStore } from '../../src/main/storage/conversations'
import { ToolFlowRunner } from '../../src/main/tools/runner'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const profile: ApiProfile = {
  id: 'p',
  name: 'p',
  baseUrl: 'http://localhost/v1',
  model: 'test',
  apiKey: 'k',
  temperature: 0.2,
  systemPrompt: '',
  maxSteps: 4
}

function flowWith(steps: ToolFlow['steps']): ToolFlow {
  return { id: 'f', name: 'test', repeat: 1, createdAt: 0, updatedAt: 0, steps }
}

function makeRunner(streamChat: (options: StreamChatOptions) => AsyncGenerator<ChatChunk>) {
  const dir = mkdtempSync(join(tmpdir(), 'qxai-runner-'))
  dirs.push(dir)
  const actions: InputAction[] = []
  const states: ToolsRunState[] = []
  const events: ChatEvent[] = []
  const conversationMap = new Map<string, Conversation>()
  let created = 0
  const conversations = {
    get: (id: string) => conversationMap.get(id) ?? null,
    create: (title = '新会话'): Conversation => {
      created += 1
      const conversation: Conversation = {
        id: `conv-${created}`,
        title,
        createdAt: 0,
        updatedAt: 0,
        messages: [],
        history: []
      }
      conversationMap.set(conversation.id, conversation)
      return conversation
    },
    save: (conversation: Conversation): void => {
      conversationMap.set(conversation.id, structuredClone(conversation))
    }
  }
  const runner = new ToolFlowRunner({
    dataDir: dir,
    getProfile: () => profile,
    streamChat,
    onState: (state) => states.push(state),
    conversations,
    emitChat: (event) => events.push(event),
    input: {
      run: async (action): Promise<ToolResult> => {
        actions.push(action)
        return { text: 'ok' }
      }
    },
    captureScreen: async () => ({ mimeType: 'image/jpeg', data: 'ZmFrZQ==' })
  })
  return { runner, actions, states, events, conversationMap }
}

describe('ToolFlowRunner', () => {
  it('clicks, asks the model and types the cleaned answer', async () => {
    const requests: StreamChatOptions[] = []
    const streamChat = async function* (options: StreamChatOptions): AsyncGenerator<ChatChunk> {
      requests.push(options)
      yield { content: '```\n你好\n```' }
    }
    const { runner, actions, states, events, conversationMap } = makeRunner(streamChat)
    await runner.run(
      flowWith([
        { id: 'a', kind: 'click', x: 0.1, y: 0.2, delayMs: 0 },
        {
          id: 'b',
          kind: 'ai',
          x: 0.3,
          y: 0.4,
          delayMs: 0,
          prompt: '写一句问候',
          screenshot: true,
          pressEnter: true
        }
      ]),
      1
    )
    expect(actions).toEqual([
      { type: 'click', x: 0.1, y: 0.2 },
      { type: 'click', x: 0.3, y: 0.4 },
      { type: 'type', text: '你好' },
      { type: 'key', keys: 'enter' }
    ])
    expect(states[0].label).toContain('点击')
    expect(states.some((state) => state.label.includes('AI 正在撰写'))).toBe(true)
    const user = requests[0].messages.find((message) => message.role === 'user')
    expect(Array.isArray(user?.content)).toBe(true)
    const parts = user?.content as { type: string }[]
    expect(parts.some((part) => part.type === 'image_url')).toBe(true)
    expect(requests[0].reasoningEffort).toBe('low')
    expect(requests[0].tools).toEqual([])
    expect(events.map((event) => event.type)).toEqual(
      expect.arrayContaining(['user', 'assistant-start', 'assistant-delta', 'assistant-done'])
    )
    const conversation = [...conversationMap.values()][0]
    expect(conversation.messages.map((message) => message.role)).toEqual([
      'user',
      'assistant'
    ])
    expect(conversation.messages[0].content).toContain('写一句问候')
    expect(conversation.messages[1].content).toBe('你好')
    expect(conversation.history).toEqual([
      { role: 'user', content: '【输入框操作】写一句问候' },
      { role: 'assistant', content: '你好' }
    ])
  })

  it('retries without the screenshot when the model rejects images', async () => {
    const requests: StreamChatOptions[] = []
    let attempt = 0
    const streamChat = async function* (options: StreamChatOptions): AsyncGenerator<ChatChunk> {
      requests.push(options)
      attempt += 1
      if (attempt === 1) throw new Error('image input unsupported')
      yield { content: '纯文本回复' }
    }
    const { runner, actions } = makeRunner(streamChat)
    await runner.run(
      flowWith([
        {
          id: 'a',
          kind: 'ai',
          x: 0.5,
          y: 0.5,
          delayMs: 0,
          prompt: '写',
          screenshot: true
        }
      ]),
      2
    )
    expect(requests).toHaveLength(3)
    const retryUser = requests[1].messages.find((message) => message.role === 'user')
    expect(typeof retryUser?.content).toBe('string')
    expect(String(retryUser?.content)).toContain('写')
    expect(actions.filter((action) => action.type === 'type')).toHaveLength(2)
  })

  it('rejects flows without steps', async () => {
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      yield { content: '' }
    }
    const { runner } = makeRunner(streamChat)
    await expect(runner.run(flowWith([]), 1)).rejects.toThrow(/至少一个/)
  })

  it('writes AI prompts and answers into the selected chat history', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qxai-runner-store-'))
    dirs.push(dir)
    const store = new ConversationStore(join(dir, 'conversations'))
    const created = store.create()
    const actions: InputAction[] = []
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      yield { content: '记录到历史' }
    }
    const runner = new ToolFlowRunner({
      dataDir: dir,
      getProfile: () => profile,
      streamChat,
      onState: () => undefined,
      conversations: store,
      input: {
        run: async (action): Promise<ToolResult> => {
          actions.push(action)
          return { text: 'ok' }
        }
      },
      captureScreen: async () => null
    })
    await runner.run(
      {
        id: 'f',
        name: 'test',
        repeat: 1,
        conversationId: created.id,
        createdAt: 0,
        updatedAt: 0,
        steps: [
          {
            id: 'a',
            kind: 'ai',
            x: 0.5,
            y: 0.5,
            delayMs: 0,
            prompt: '写入历史',
            screenshot: false
          }
        ]
      },
      1
    )
    const saved = store.get(created.id)
    expect(saved?.messages.map((message) => message.role)).toEqual(['user', 'assistant'])
    expect(saved?.messages[1].content).toBe('记录到历史')
    expect(saved?.history).toEqual([
      { role: 'user', content: '【输入框操作】写入历史' },
      { role: 'assistant', content: '记录到历史' }
    ])
    expect(store.list()).toHaveLength(1)
    expect(actions.some((action) => action.type === 'type')).toBe(true)
  })
})

describe('ToolFlowRunner universal graphs', () => {
  it('runs connected key/type/mouse nodes in edge order', async () => {
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      yield { content: 'unused' }
    }
    const { runner, actions } = makeRunner(streamChat)
    await runner.runGraph(
      {
        id: 'g',
        name: 'graph',
        kind: 'universal',
        steps: [],
        repeat: 1,
        createdAt: 0,
        updatedAt: 0,
        graph: {
          nodes: [
            { id: 'a', kind: 'key', x: 0, y: 0, delayMs: 0, keys: 'ctrl+s' },
            { id: 'b', kind: 'type', x: 300, y: 0, delayMs: 0, text: '你好', pressEnter: true },
            {
              id: 'c',
              kind: 'mouse',
              x: 600,
              y: 0,
              delayMs: 0,
              button: 'left',
              mouseAction: 'click',
              from: { x: 0.25, y: 0.5 }
            },
            {
              id: 'd',
              kind: 'mouse',
              x: 900,
              y: 0,
              delayMs: 0,
              button: 'right',
              mouseAction: 'drag',
              from: { x: 0.2, y: 0.7 },
              to: { x: 0.7, y: 0.8 },
              holdMs: 1200
            }
          ],
          edges: [
            { id: 'e1', from: 'a', to: 'b' },
            { id: 'e2', from: 'b', to: 'c' },
            { id: 'e3', from: 'c', to: 'd' }
          ]
        }
      },
      1
    )
    expect(actions).toEqual([
      { type: 'key', keys: 'ctrl+s' },
      { type: 'type', text: '你好' },
      { type: 'key', keys: 'enter' },
      { type: 'click', x: 0.25, y: 0.5, button: 'left', clicks: 1 },
      {
        type: 'drag',
        fromX: 0.2,
        fromY: 0.7,
        toX: 0.7,
        toY: 0.8,
        button: 'right',
        durationMs: 1200
      }
    ])
  })

  it('lets an AI-tool node call a selected tool after approval', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qxai-runner-tool-'))
    dirs.push(dir)
    const calls: { name: string; args: Record<string, unknown> }[] = []
    const approvals: { toolName: string; args: Record<string, unknown> }[] = []
    let request = 0
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      request += 1
      if (request === 1) {
        yield { toolCallDeltas: [{ index: 0, id: 'call_1', name: 'agent_click', argumentsDelta: '' }] }
        yield {
          toolCallDeltas: [
            { index: 0, argumentsDelta: '{"x":0.4,"y":0.5}' }
          ]
        }
        yield { finishReason: 'tool_calls' }
        return
      }
      yield { content: '操作完成。' }
    }
    const runner = new ToolFlowRunner({
      dataDir: dir,
      getProfile: () => profile,
      streamChat,
      onState: () => undefined,
      conversations: {
        get: () => null,
        create: () => ({
          id: 'c',
          title: '新会话',
          createdAt: 0,
          updatedAt: 0,
          messages: [],
          history: []
        }),
        save: () => undefined
      },
      input: {
        run: async (): Promise<ToolResult> => ({ text: 'ok' })
      },
      captureScreen: async () => null,
      tools: {
        getTools: () => [],
        getBuiltinTools: () => [
          {
            type: 'function',
            function: { name: 'agent_click', description: 'click', parameters: {} }
          }
        ],
        callTool: async () => 'mcp',
        callBuiltinTool: async (name, args) => {
          calls.push({ name, args })
          return '已点击'
        },
        isBuiltinTool: (name) => name === 'agent_click',
        isAutoApprovedTool: () => false,
        requestApproval: async (approval) => {
          approvals.push({ toolName: approval.toolName, args: approval.args })
          return 'allow'
        },
        maxToolResultChars: 4000,
        toolTimeoutMs: 3000
      }
    })
    await runner.runGraph(
      {
        id: 'g2',
        name: 'ai tool',
        kind: 'universal',
        steps: [],
        repeat: 1,
        createdAt: 0,
        updatedAt: 0,
        graph: {
          nodes: [
            {
              id: 'a',
              kind: 'aiTool',
              x: 0,
              y: 0,
              delayMs: 0,
              prompt: '点击坐标',
              toolNames: ['agent_click']
            }
          ],
          edges: []
        }
      },
      1
    )
    expect(approvals).toEqual([{ toolName: 'agent_click', args: { x: 0.4, y: 0.5 } }])
    expect(calls).toEqual([{ name: 'agent_click', args: { x: 0.4, y: 0.5 } }])
    expect(request).toBe(2)
  })

  it('rejects an empty graph', async () => {
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      yield { content: '' }
    }
    const { runner } = makeRunner(streamChat)
    await expect(
      runner.runGraph(
        {
          id: 'g3',
          name: 'empty',
          kind: 'universal',
          steps: [],
          repeat: 1,
          createdAt: 0,
          updatedAt: 0,
          graph: { nodes: [], edges: [] }
        },
        1
      )
    ).rejects.toThrow(/至少一个/)
  })

  it('follows only the branch chosen by an AI judge node', async () => {
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      yield { content: '{"result":"right","reason":"right branch"}' }
    }
    const { runner, actions } = makeRunner(streamChat)
    await runner.runGraph(
      {
        id: 'judge',
        name: 'judge',
        kind: 'universal',
        steps: [],
        repeat: 1,
        createdAt: 0,
        updatedAt: 0,
        graph: {
          nodes: [
            {
              id: 'j',
              kind: 'aiJudge',
              x: 0,
              y: 0,
              delayMs: 0,
              prompt: '判断',
              screenshot: false,
              judgeResults: [
                { id: 'left', name: '左', condition: '左侧' },
                { id: 'right', name: '右', condition: '右侧' }
              ]
            },
            { id: 'a', kind: 'type', x: 300, y: 0, delayMs: 0, text: 'LEFT' },
            { id: 'b', kind: 'type', x: 300, y: 200, delayMs: 0, text: 'RIGHT' }
          ],
          edges: [
            { id: 'e1', from: 'j', to: 'a', port: 'left' },
            { id: 'e2', from: 'j', to: 'b', port: 'right' }
          ]
        }
      },
      1
    )
    expect(actions).toEqual([{ type: 'type', text: 'RIGHT' }])
  })

  it('allows a judge branch to loop back and choose a different result', async () => {
    let judgeCalls = 0
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      judgeCalls += 1
      yield {
        content:
          judgeCalls === 1
            ? '{"result":"again","reason":"retry"}'
            : '{"result":"done","reason":"finished"}'
      }
    }
    const { runner, actions } = makeRunner(streamChat)
    await runner.runGraph(
      {
        id: 'loop',
        name: 'loop',
        kind: 'universal',
        steps: [],
        repeat: 1,
        createdAt: 0,
        updatedAt: 0,
        graph: {
          nodes: [
            {
              id: 'j',
              kind: 'aiJudge',
              x: 0,
              y: 0,
              delayMs: 0,
              prompt: '循环判断',
              screenshot: false,
              judgeResults: [
                { id: 'again', name: '再来一次', condition: '还没好' },
                { id: 'done', name: '完成', condition: '已经好了' }
              ]
            },
            { id: 'againNode', kind: 'type', x: 300, y: 100, delayMs: 0, text: 'AGAIN' },
            { id: 'doneNode', kind: 'type', x: 300, y: 220, delayMs: 0, text: 'DONE' }
          ],
          edges: [
            { id: 'e1', from: 'j', to: 'againNode', port: 'again' },
            { id: 'e2', from: 'againNode', to: 'j' },
            { id: 'e3', from: 'j', to: 'doneNode', port: 'done' }
          ]
        }
      },
      1
    )
    expect(actions).toEqual([
      { type: 'type', text: 'AGAIN' },
      { type: 'type', text: 'DONE' }
    ])
    expect(judgeCalls).toBe(2)
  })

  it('runs parallel branches concurrently and continues after all finish', async () => {
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      yield { content: 'unused' }
    }
    const { runner, actions } = makeRunner(streamChat)
    await runner.runGraph(
      {
        id: 'parallel',
        name: 'parallel',
        kind: 'universal',
        steps: [],
        repeat: 1,
        createdAt: 0,
        updatedAt: 0,
        graph: {
          nodes: [
            {
              id: 'p',
              kind: 'parallel',
              x: 0,
              y: 0,
              delayMs: 0,
              parallelCount: 2,
              conflictPolicy: 'queue'
            },
            { id: 'a', kind: 'type', x: 300, y: 0, delayMs: 0, text: 'A' },
            { id: 'b', kind: 'type', x: 300, y: 150, delayMs: 0, text: 'B' },
            { id: 'after', kind: 'type', x: 600, y: 75, delayMs: 0, text: 'AFTER' }
          ],
          edges: [
            { id: 'e1', from: 'p', to: 'a', port: 'b0' },
            { id: 'e2', from: 'p', to: 'b', port: 'b1' },
            { id: 'e3', from: 'p', to: 'after', port: 'done' }
          ]
        }
      },
      1
    )
    expect(actions).toHaveLength(3)
    expect(actions[2]).toEqual({ type: 'type', text: 'AFTER' })
    const branchTexts = actions
      .slice(0, 2)
      .map((action) => (action.type === 'type' ? action.text : ''))
      .sort()
    expect(branchTexts).toEqual(['A', 'B'])
  })

  it('waits for a regional pixel change before following the changed port', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qxai-runner-diff-'))
    dirs.push(dir)
    const actions: InputAction[] = []
    let captures = 0
    const streamChat = async function* (): AsyncGenerator<ChatChunk> {
      yield { content: 'unused' }
    }
    const runner = new ToolFlowRunner({
      dataDir: dir,
      getProfile: () => profile,
      streamChat,
      onState: () => undefined,
      conversations: {
        get: () => null,
        create: () => ({
          id: 'c',
          title: '新会话',
          createdAt: 0,
          updatedAt: 0,
          messages: [],
          history: []
        }),
        save: () => undefined
      },
      input: {
        run: async (action): Promise<ToolResult> => {
          actions.push(action)
          return { text: 'ok' }
        }
      },
      captureTarget: async (target) => {
        captures += 1
        const bitmap = Buffer.alloc(400, captures === 1 ? 0 : 255)
        return {
          mode: target.mode,
          image: { mimeType: 'image/jpeg', data: 'ZmFrZQ==' },
          bitmap,
          rect: { x: 0, y: 0, width: 100, height: 100 },
          screenWidth: 100,
          screenHeight: 100,
          label: 'region'
        }
      }
    })
    await runner.runGraph(
      {
        id: 'diff',
        name: 'diff',
        kind: 'universal',
        steps: [],
        repeat: 1,
        createdAt: 0,
        updatedAt: 0,
        graph: {
          nodes: [
            {
              id: 'w',
              kind: 'diffWatch',
              x: 0,
              y: 0,
              delayMs: 0,
              target: { mode: 'region', region: { x: 0, y: 0, width: 0.5, height: 0.5 } },
              pollMs: 100,
              changeThreshold: 0.1
            },
            { id: 't', kind: 'type', x: 300, y: 0, delayMs: 0, text: 'CHANGED' }
          ],
          edges: [{ id: 'e1', from: 'w', to: 't', port: 'changed' }]
        }
      },
      1
    )
    expect(captures).toBe(2)
    expect(actions).toEqual([{ type: 'type', text: 'CHANGED' }])
  })
})

describe('ToolFlowRunner window targets', () => {
  it('converts window-relative tool coordinates to full-screen coordinates', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qxai-runner-window-'))
    dirs.push(dir)
    const calls: { name: string; args: Record<string, unknown> }[] = []
    const approvals: { args: Record<string, unknown> }[] = []
    const requests: StreamChatOptions[] = []
    let request = 0
    const streamChat = async function* (options: StreamChatOptions): AsyncGenerator<ChatChunk> {
      requests.push(options)
      request += 1
      if (request === 1) {
        yield { toolCallDeltas: [{ index: 0, id: 'call_1', name: 'agent_click', argumentsDelta: '' }] }
        yield { toolCallDeltas: [{ index: 0, argumentsDelta: '{"x":0.5,"y":0.5}' }] }
        yield { finishReason: 'tool_calls' }
        return
      }
      yield { content: '窗口操作完成' }
    }
    const runner = new ToolFlowRunner({
      dataDir: dir,
      getProfile: () => profile,
      streamChat,
      onState: () => undefined,
      conversations: {
        get: () => null,
        create: () => ({
          id: 'c',
          title: '新会话',
          createdAt: 0,
          updatedAt: 0,
          messages: [],
          history: []
        }),
        save: () => undefined
      },
      input: { run: async (): Promise<ToolResult> => ({ text: 'ok' }) },
      captureTarget: async (target) => ({
        mode: target.mode,
        image: { mimeType: 'image/jpeg', data: 'ZmFrZQ==' },
        rect: { x: 100, y: 50, width: 400, height: 200 },
        screenWidth: 2000,
        screenHeight: 1000,
        label: 'window'
      }),
      tools: {
        getTools: () => [],
        getBuiltinTools: () => [
          {
            type: 'function',
            function: { name: 'agent_click', description: 'click', parameters: {} }
          }
        ],
        callTool: async () => 'mcp',
        callBuiltinTool: async (name, args) => {
          calls.push({ name, args })
          return '已点击'
        },
        isBuiltinTool: (name) => name === 'agent_click',
        isAutoApprovedTool: () => false,
        requestApproval: async (approval) => {
          approvals.push({ args: approval.args })
          return 'allow'
        },
        maxToolResultChars: 4000,
        toolTimeoutMs: 3000
      }
    })
    await runner.runGraph(
      {
        id: 'window',
        name: 'window',
        kind: 'universal',
        steps: [],
        repeat: 1,
        createdAt: 0,
        updatedAt: 0,
        graph: {
          nodes: [
            {
              id: 'w',
              kind: 'windowAi',
              x: 0,
              y: 0,
              delayMs: 0,
              prompt: '点击窗口中间',
              toolNames: ['agent_click'],
              target: { mode: 'window', windowTitle: '记事本', focus: false }
            }
          ],
          edges: []
        }
      },
      1
    )
    expect(calls).toEqual([{ name: 'agent_click', args: { x: 0.15, y: 0.15 } }])
    expect(approvals).toEqual([{ args: { x: 0.15, y: 0.15 } }])
    const firstUser = requests[0].messages.find((message) => message.role === 'user')
    expect(Array.isArray(firstUser?.content)).toBe(true)
  })
})
