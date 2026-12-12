import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppContext, type AppHooks } from '../../src/main/appContext'
import type { McpManager } from '../../src/main/mcp/manager'
import { ConfigStore, type SecretCrypto } from '../../src/main/storage/config'
import { ConversationStore } from '../../src/main/storage/conversations'

const dirs: string[] = []

const fakeCrypto: SecretCrypto = {
  available: false,
  encrypt: (value) => value,
  decrypt: (value) => value
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function makeContext(): { context: AppContext; applyAgentConfig: ReturnType<typeof vi.fn> } {
  const dir = mkdtempSync(join(tmpdir(), 'qxai-context-'))
  dirs.push(dir)
  const configStore = new ConfigStore(join(dir, 'config.json'), fakeCrypto)
  const conversations = new ConversationStore(join(dir, 'conversations'))
  const mcp = {
    getOpenAITools: () => [],
    callTool: async () => ({ text: '' }),
    onChange: () => undefined,
    startAll: async () => undefined
  } as unknown as McpManager
  const context = new AppContext({
    appVersion: 'test',
    configStore,
    conversations,
    mcp
  })
  const applyAgentConfig = vi.fn()
  const hooks: AppHooks = {
    broadcast: () => undefined,
    showMain: () => undefined,
    updatePill: () => undefined,
    applyAutoStart: () => undefined,
    registerHotkey: () => true,
    setHideOnBlur: () => undefined,
    hideForInput: () => undefined,
    applyAgentConfig
  }
  context.setHooks(hooks)
  return { context, applyAgentConfig }
}

describe('AppContext agent settings', () => {
  it('applies the agent config immediately when the provider changes', async () => {
    const { context, applyAgentConfig } = makeContext()
    const agent = context.getConfig().agent

    const custom = await context.saveConfig({
      agent: { ...agent, provider: 'custom', customCommand: 'my-agent --prompt {prompt}' }
    })
    expect(custom.agent.provider).toBe('custom')
    expect(applyAgentConfig).toHaveBeenCalledTimes(1)

    const off = await context.saveConfig({ agent: { ...custom.agent, provider: 'off' } })
    expect(off.agent.provider).toBe('off')
    expect(applyAgentConfig).toHaveBeenCalledTimes(2)
    expect(applyAgentConfig.mock.calls[1][0].agent.provider).toBe('off')
  })

  it('does not restart the agent for unrelated settings', async () => {
    const { context, applyAgentConfig } = makeContext()
    await context.saveConfig({ uiPreset: 'glass' })
    expect(applyAgentConfig).not.toHaveBeenCalled()
  })
})
