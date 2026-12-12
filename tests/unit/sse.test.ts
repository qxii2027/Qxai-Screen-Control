import { describe, expect, it } from 'vitest'
import { SSEDecoder } from '../../src/main/llm/sse'

const enc = new TextEncoder()

describe('SSEDecoder', () => {
  it('parses a single data event', () => {
    const d = new SSEDecoder()
    const out = d.push(enc.encode('data: {"a":1}\n\n'))
    expect(out).toEqual([{ event: undefined, data: '{"a":1}' }])
  })

  it('parses an event split across chunks', () => {
    const d = new SSEDecoder()
    expect(d.push(enc.encode('data: {"a"'))).toEqual([])
    const out = d.push(enc.encode(':1}\n\n'))
    expect(out).toEqual([{ event: undefined, data: '{"a":1}' }])
  })

  it('joins multi-line data fields with newline', () => {
    const d = new SSEDecoder()
    const out = d.push(enc.encode('data: line1\ndata: line2\n\n'))
    expect(out).toEqual([{ event: undefined, data: 'line1\nline2' }])
  })

  it('passes [DONE] through as data', () => {
    const d = new SSEDecoder()
    const out = d.push(enc.encode('data: [DONE]\n\n'))
    expect(out).toEqual([{ event: undefined, data: '[DONE]' }])
  })

  it('handles CRLF line endings', () => {
    const d = new SSEDecoder()
    const out = d.push(enc.encode('data: hello\r\n\r\n'))
    expect(out).toEqual([{ event: undefined, data: 'hello' }])
  })

  it('captures event names', () => {
    const d = new SSEDecoder()
    const out = d.push(enc.encode('event: ping\ndata: 1\n\n'))
    expect(out).toEqual([{ event: 'ping', data: '1' }])
  })

  it('handles multiple events in one chunk', () => {
    const d = new SSEDecoder()
    const out = d.push(enc.encode('data: a\n\ndata: b\n\n'))
    expect(out.map((m) => m.data)).toEqual(['a', 'b'])
  })

  it('decodes multibyte characters split across chunks', () => {
    const d = new SSEDecoder()
    const bytes = enc.encode('data: 你好\n\n')
    const mid = 8
    expect(d.push(bytes.slice(0, mid))).toEqual([])
    const out = d.push(bytes.slice(mid))
    expect(out).toEqual([{ event: undefined, data: '你好' }])
  })

  it('flushes a trailing event without blank line', () => {
    const d = new SSEDecoder()
    expect(d.push(enc.encode('data: tail'))).toEqual([])
    expect(d.flush()).toEqual([{ event: undefined, data: 'tail' }])
  })
})
