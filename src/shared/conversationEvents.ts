import type { ChatEvent, ChatMessage, Conversation } from './types'
import { deriveTitle } from './format'

/**
 * Apply a streaming chat event to the conversation held by the UI.
 * Pure function so it can be unit tested without Electron.
 */
export function applyChatEvent(conversation: Conversation, event: ChatEvent): Conversation {
  switch (event.type) {
    case 'user': {
      if (conversation.messages.some((message) => message.id === event.message.id)) {
        return conversation
      }
      const isFirst = conversation.messages.length === 0
      return {
        ...conversation,
        title:
          isFirst && conversation.title === '新会话'
            ? deriveTitle(event.message.content)
            : conversation.title,
        messages: [...conversation.messages, event.message]
      }
    }
    case 'assistant-start': {
      if (conversation.messages.some((message) => message.id === event.messageId)) {
        return conversation
      }
      const placeholder: ChatMessage = {
        id: event.messageId,
        role: 'assistant',
        content: '',
        createdAt: Date.now()
      }
      return { ...conversation, messages: [...conversation.messages, placeholder] }
    }
    case 'assistant-delta': {
      return {
        ...conversation,
        messages: conversation.messages.map((message) =>
          message.id === event.messageId
            ? { ...message, content: message.content + event.delta }
            : message
        )
      }
    }
    case 'assistant-done': {
      const exists = conversation.messages.some((message) => message.id === event.message.id)
      return {
        ...conversation,
        messages: exists
          ? conversation.messages.map((message) =>
              message.id === event.message.id ? event.message : message
            )
          : [...conversation.messages, event.message]
      }
    }
    case 'tool-update': {
      return {
        ...conversation,
        messages: conversation.messages.map((message) => {
          if (message.id !== event.messageId) return message
          const calls = message.toolCalls ? [...message.toolCalls] : []
          const index = calls.findIndex((call) => call.id === event.toolCall.id)
          if (index >= 0) calls[index] = event.toolCall
          else calls.push(event.toolCall)
          return { ...message, toolCalls: calls }
        })
      }
    }
    default:
      return conversation
  }
}
