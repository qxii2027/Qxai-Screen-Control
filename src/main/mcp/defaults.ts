import type { McpServerConfig } from '@shared/types'
import { defaultWebSearchServer } from '@shared/mcpPresets'
import { DEFAULT_SYSTEM_PROMPT } from '@shared/prompts'

export { DEFAULT_SYSTEM_PROMPT }

export function defaultMcpServers(): McpServerConfig[] {
  return [
    {
      id: 'desktop-commander',
      name: 'desktop-commander',
      command: 'npx',
      args: ['-y', '@wonderwhy-er/desktop-commander@latest', '--no-onboarding'],
      env: {},
      enabled: true
    },
    defaultWebSearchServer()
  ]
}
