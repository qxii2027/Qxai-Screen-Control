import { describe, expect, it } from 'vitest'
import {
  formatDuration,
  formatRelativeTime,
  formatToolArgs,
  statusLabel
} from '../../src/shared/format'

describe('formatToolArgs', () => {
  it('pretty prints json', () => {
    expect(formatToolArgs({ a: 1, b: { c: 2 } })).toBe(
      '{\n  "a": 1,\n  "b": {\n    "c": 2\n  }\n}'
    )
  })

  it('truncates long output', () => {
    const text = formatToolArgs({ value: 'x'.repeat(1000) }, 60)
    expect(text.length).toBeLessThanOrEqual(61)
    expect(text.endsWith('…')).toBe(true)
  })

  it('handles empty args', () => {
    expect(formatToolArgs({})).toBe('{}')
  })
})

describe('formatRelativeTime', () => {
  const now = new Date('2026-10-17T12:00:00').getTime()

  it('formats recent times', () => {
    expect(formatRelativeTime(now - 10_000, now)).toBe('刚刚')
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 分钟前')
    expect(formatRelativeTime(now - 3 * 3600_000, now)).toBe('3 小时前')
    expect(formatRelativeTime(now - 26 * 3600_000, now)).toBe('昨天')
  })

  it('formats older dates', () => {
    expect(formatRelativeTime(new Date('2026-01-02T08:00:00').getTime(), now)).toBe('2026-01-02')
  })
})

describe('formatDuration', () => {
  it('formats durations', () => {
    expect(formatDuration(120)).toBe('120 ms')
    expect(formatDuration(1500)).toBe('1.5 s')
    expect(formatDuration(65_000)).toBe('1 m 5 s')
    expect(formatDuration(undefined)).toBe('')
  })
})

describe('statusLabel', () => {
  it('maps statuses to Chinese labels', () => {
    expect(statusLabel('pending')).toBe('等待确认')
    expect(statusLabel('done')).toBe('完成')
    expect(statusLabel('weird')).toBe('weird')
  })
})
