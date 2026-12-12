import { describe, expect, it } from 'vitest'
import { McpManager } from '../../src/main/mcp/manager'
import { MCP_PRESETS, presetToServer } from '../../src/shared/mcpPresets'

const enabled = process.env.QXAI_TEST_PLAYWRIGHT === '1'
const preset = MCP_PRESETS.find((item) => item.id === 'browser-sandbox')

describe.skipIf(!enabled || !preset)('Playwright browser MCP integration', () => {
  it(
    'launches an isolated browser and opens a page',
    async () => {
      const manager = new McpManager(() => [presetToServer(preset!)])
      try {
        await manager.startAll()
        const status = manager.statuses()[0]
        console.info('state:', status.state, 'tools:', status.toolCount)
        if (status.logs.length) console.info('logs:\n' + status.logs.join('\n'))
        expect(status.state).toBe('ready')
        const navigate = status.tools.find((tool) => tool.name === 'browser_navigate')
        expect(navigate).toBeTruthy()

        const result = await manager.callTool(
          navigate!.namespacedName,
          { url: 'https://www.baidu.com' },
          AbortSignal.timeout(90000)
        )
        console.info('navigate result:', result.text.slice(0, 400))
        expect(result.text).toContain('baidu.com')
      } finally {
        await manager.stopAll()
      }
    },
    600000
  )
})
