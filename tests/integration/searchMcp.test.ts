import { describe, expect, it } from 'vitest'
import { McpManager } from '../../src/main/mcp/manager'
import { defaultWebSearchServer } from '../../src/shared/mcpPresets'

const enabled = process.env.QXAI_TEST_SEARCH === '1'

describe.skipIf(!enabled)('web search MCP integration', () => {
  it(
    'starts the bundled search server, lists tools and searches',
    async () => {
      const manager = new McpManager(() => [defaultWebSearchServer()])
      try {
        await manager.startAll()
        const status = manager.statuses()[0]
        console.info('state:', status.state, 'tools:', status.toolCount)
        console.info('tool names:', status.tools.map((tool) => tool.namespacedName).join(', '))
        if (status.logs.length) console.info('logs:\n' + status.logs.join('\n'))
        expect(status.state).toBe('ready')
        const search = status.tools.find((tool) => tool.name === 'baidu_search')
        expect(search).toBeTruthy()

        const result = await manager.callTool(
          search!.namespacedName,
          { query: 'Node.js 最新 LTS 版本' },
          AbortSignal.timeout(60000)
        )
        console.info('search result:', result.text.slice(0, 600))
        expect(result.text.length).toBeGreaterThan(20)
      } finally {
        await manager.stopAll()
      }
    },
    600000
  )
})
