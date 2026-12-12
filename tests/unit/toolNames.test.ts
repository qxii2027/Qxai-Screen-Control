import { describe, expect, it } from 'vitest'
import {
  parseNamespacedToolName,
  sanitizeSegment,
  toNamespacedToolName
} from '../../src/main/agent/toolNames'

describe('sanitizeSegment', () => {
  it('replaces invalid characters', () => {
    expect(sanitizeSegment('desktop commander/execute command')).toBe(
      'desktop_commander_execute_command'
    )
  })

  it('falls back for empty values', () => {
    expect(sanitizeSegment('')).toBe('tool')
  })
})

describe('toNamespacedToolName', () => {
  it('builds mcp__server__tool', () => {
    expect(toNamespacedToolName('desktop-commander', 'execute_command')).toBe(
      'mcp__desktop-commander__execute_command'
    )
  })

  it('sanitizes invalid characters', () => {
    expect(toNamespacedToolName('my server', 'do.thing')).toBe('mcp__my_server__do_thing')
  })

  it('keeps names within 64 characters and deterministic', () => {
    const server = 's'.repeat(60)
    const tool = 't'.repeat(60)
    const a = toNamespacedToolName(server, tool)
    const b = toNamespacedToolName(server, tool)
    expect(a.length).toBeLessThanOrEqual(64)
    expect(a).toBe(b)
  })

  it('keeps different long names distinct', () => {
    const a = toNamespacedToolName('s'.repeat(60), 'tool-a')
    const b = toNamespacedToolName('s'.repeat(60), 'tool-b')
    expect(a).not.toBe(b)
  })
})

describe('parseNamespacedToolName', () => {
  it('round-trips a normal name', () => {
    expect(parseNamespacedToolName('mcp__desktop-commander__execute_command')).toEqual({
      server: 'desktop-commander',
      tool: 'execute_command'
    })
  })

  it('returns null for unrelated names', () => {
    expect(parseNamespacedToolName('get_weather')).toBeNull()
  })
})
