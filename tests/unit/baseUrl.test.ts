import { describe, expect, it } from 'vitest'
import { normalizeApiBase, normalizeChatCompletionsUrl } from '../../src/main/llm/baseUrl'

describe('normalizeApiBase', () => {
  it('keeps an explicit version segment', () => {
    expect(normalizeApiBase('https://api.openai.com/v1')).toBe('https://api.openai.com/v1')
    expect(normalizeApiBase('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1')
  })

  it('appends /v1 when missing', () => {
    expect(normalizeApiBase('https://api.example.com')).toBe('https://api.example.com/v1')
  })

  it('strips a trailing chat completions path', () => {
    expect(normalizeApiBase('https://api.example.com/v1/chat/completions')).toBe(
      'https://api.example.com/v1'
    )
  })

  it('keeps non-v1 version segments', () => {
    expect(normalizeApiBase('https://api.example.com/api/v3')).toBe('https://api.example.com/api/v3')
    expect(normalizeApiBase('https://example.com/v1beta')).toBe('https://example.com/v1beta')
  })
})

describe('normalizeChatCompletionsUrl', () => {
  it('builds the completions url', () => {
    expect(normalizeChatCompletionsUrl('https://api.openai.com/v1')).toBe(
      'https://api.openai.com/v1/chat/completions'
    )
    expect(normalizeChatCompletionsUrl('https://api.example.com/')).toBe(
      'https://api.example.com/v1/chat/completions'
    )
  })

  it('does not double-append', () => {
    expect(normalizeChatCompletionsUrl('https://api.example.com/v1/chat/completions')).toBe(
      'https://api.example.com/v1/chat/completions'
    )
  })
})
