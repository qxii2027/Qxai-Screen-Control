import { describe, expect, it } from 'vitest'
import {
  defaultWebSearchServer,
  isWebSearchServer,
  MCP_PRESETS,
  presetToServer
} from '../../src/shared/mcpPresets'

describe('MCP search presets', () => {
  it('ships unique, launchable presets', () => {
    expect(MCP_PRESETS.length).toBeGreaterThanOrEqual(4)
    expect(new Set(MCP_PRESETS.map((preset) => preset.id)).size).toBe(MCP_PRESETS.length)
    for (const preset of MCP_PRESETS) {
      expect(preset.command).toBeTruthy()
      expect(preset.args.length).toBeGreaterThan(0)
      expect(preset.description).toBeTruthy()
    }
  })

  it('defaults to the keyless Baidu search server', () => {
    const server = defaultWebSearchServer()
    expect(server.id).toBe('web-search')
    expect(server.enabled).toBe(true)
    expect(server.args.join(' ')).toContain('baidu-search-mcp')
    expect(isWebSearchServer(server)).toBe(true)
  })

  it('recognizes search presets but not the browser-only preset', () => {
    for (const preset of MCP_PRESETS) {
      const server = presetToServer(preset)
      if (preset.id === 'browser-sandbox') {
        expect(isWebSearchServer(server)).toBe(false)
      } else {
        expect(isWebSearchServer(server)).toBe(true)
      }
    }
  })
})
