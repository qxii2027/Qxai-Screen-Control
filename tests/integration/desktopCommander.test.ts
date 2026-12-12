import { describe, expect, it } from 'vitest'
import { McpManager } from '../../src/main/mcp/manager'
import type { McpServerConfig } from '../../src/shared/types'

const enabled = process.env.QXAI_TEST_DESKTOP_COMMANDER === '1'

const config: McpServerConfig = {
  id: 'desktop-commander',
  name: 'desktop-commander',
  command: 'npx',
  args: ['-y', '@wonderwhy-er/desktop-commander@latest', '--no-onboarding'],
  env: {},
  enabled: true
}

describe.skipIf(!enabled)('desktop-commander integration', () => {
  it(
    'starts the server and lists tools',
    async () => {
      const manager = new McpManager(() => [config])
      try {
        await manager.startAll()
        const status = manager.statuses()[0]
        console.info('state:', status.state, 'tools:', status.toolCount)
        console.info(
          'tool names:',
          status.tools.map((t) => t.namespacedName).join(', ')
        )
        if (status.logs.length) console.info('logs:\n' + status.logs.join('\n'))
        expect(status.state).toBe('ready')
        expect(status.toolCount).toBeGreaterThan(0)

        const configTool = status.tools.find((t) => t.name.includes('get_config'))
        if (configTool) {
          const result = await manager.callTool(
            configTool.namespacedName,
            {},
            AbortSignal.timeout(30000)
          )
          console.info('get_config result:', result.text.slice(0, 500))
          expect(result.text.length).toBeGreaterThan(0)
        }
      } finally {
        await manager.stopAll()
      }
    },
    600000
  )
})
