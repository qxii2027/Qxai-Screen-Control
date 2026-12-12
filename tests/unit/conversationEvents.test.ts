import { describe, expect, it } from 'vitest'
import { applyChatEvent } from '../../src/shared/conversationEvents'
import type { ChatEvent, Conversation, ToolCallRecord } from '../../src/shared/types'

function emptyConversation(): Conversation {
  return {
    id: 'c1',
    title: '新会话',
    createdAt: 1,
    updatedAt: 1,
    messages: [],
    history: []
  }
}

const toolCall: ToolCallRecord = {
  id: 'call_1',
  name: 'mcp__srv__do',
  displayName: 'srv/do',
  server: 'srv',
  args: { x: 1 },
  status: 'running'
}

describe('applyChatEvent', () => {
  it('appends a user message and derives the title', () => {
    const event: ChatEvent = {
      type: 'user',
      conversationId: 'c1',
      message: { id: 'm1', role: 'user', content: '帮我整理桌面文件', createdAt: 2 }
    }
    const next = applyChatEvent(emptyConversation(), event)
    expect(next.messages).toHaveLength(1)
    expect(next.title).toBe('帮我整理桌面文件')
  })

  it('streams deltas into the assistant placeholder', () => {
    let conversation = applyChatEvent(emptyConversation(), {
      type: 'assistant-start',
      conversationId: 'c1',
      messageId: 'a1'
    })
    conversation = applyChatEvent(conversation, {
      type: 'assistant-delta',
      conversationId: 'c1',
      messageId: 'a1',
      delta: '你'
    })
    conversation = applyChatEvent(conversation, {
      type: 'assistant-delta',
      conversationId: 'c1',
      messageId: 'a1',
      delta: '好'
    })
    expect(conversation.messages[0].content).toBe('你好')
  })

  it('adds and updates tool calls', () => {
    let conversation = applyChatEvent(emptyConversation(), {
      type: 'assistant-start',
      conversationId: 'c1',
      messageId: 'a1'
    })
    conversation = applyChatEvent(conversation, {
      type: 'tool-update',
      conversationId: 'c1',
      messageId: 'a1',
      toolCall
    })
    conversation = applyChatEvent(conversation, {
      type: 'tool-update',
      conversationId: 'c1',
      messageId: 'a1',
      toolCall: { ...toolCall, status: 'done', result: 'ok' }
    })
    expect(conversation.messages[0].toolCalls).toHaveLength(1)
    expect(conversation.messages[0].toolCalls?.[0].status).toBe('done')
    expect(conversation.messages[0].toolCalls?.[0].result).toBe('ok')
  })

  it('replaces the placeholder when the assistant finishes', () => {
    let conversation = applyChatEvent(emptyConversation(), {
      type: 'assistant-start',
      conversationId: 'c1',
      messageId: 'a1'
    })
    const final = {
      id: 'a1',
      role: 'assistant' as const,
      content: '完成',
      createdAt: 3
    }
    conversation = applyChatEvent(conversation, {
      type: 'assistant-done',
      conversationId: 'c1',
      message: final
    })
    expect(conversation.messages).toHaveLength(1)
    expect(conversation.messages[0]).toEqual(final)
  })

  it('ignores duplicate user events and unrelated events', () => {
    const base = applyChatEvent(emptyConversation(), {
      type: 'user',
      conversationId: 'c1',
      message: { id: 'm1', role: 'user', content: 'hi', createdAt: 2 }
    })
    const duplicated = applyChatEvent(base, {
      type: 'user',
      conversationId: 'c1',
      message: { id: 'm1', role: 'user', content: 'hi', createdAt: 2 }
    })
    expect(duplicated.messages).toHaveLength(1)
    const status = applyChatEvent(base, {
      type: 'status',
      conversationId: 'c1',
      status: 'idle'
    })
    expect(status).toBe(base)
  })
})
