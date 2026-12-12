import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ConfigStore, defaultConfig, type SecretCrypto } from '../../src/main/storage/config'

const fakeCrypto: SecretCrypto = {
  available: true,
  encrypt: (value) => `enc:${Buffer.from(value, 'utf8').toString('base64')}`,
  decrypt: (value) =>
    value.startsWith('enc:')
      ? Buffer.from(value.slice(4), 'base64').toString('utf8')
      : value
}

const dirs: string[] = []

function tempConfigPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'qxai-config-'))
  dirs.push(dir)
  return join(dir, 'config.json')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('defaultConfig', () => {
  it('ships desktop-commander and an empty profile', () => {
    const config = defaultConfig()
    expect(config.mcpServers.map((s) => s.id)).toContain('desktop-commander')
    expect(config.mcpServers[0].args.join(' ')).toContain('@wonderwhy-er/desktop-commander')
    expect(config.profiles).toHaveLength(1)
    expect(config.hotkey).toBe('Alt+Q')
    expect(config.hideOnBlur).toBe(true)
    expect(config.maxToolResultChars).toBe(40000)
    expect(config.desktopContext).toBe(true)
    expect(config.uiPreset).toBe('secretary')
    expect(config.webSearchMigrated).toBe(true)
    expect(config.mcpServers.map((server) => server.id)).toContain('web-search')
    const search = config.mcpServers.find((server) => server.id === 'web-search')
    expect(search?.args.join(' ')).toContain('baidu-search-mcp')
  })

  it('adds the bundled web search server once for legacy configs', () => {
    const path = tempConfigPath()
    writeFileSync(
      path,
      JSON.stringify({
        mcpServers: [
          {
            id: 'desktop-commander',
            name: 'desktop-commander',
            command: 'npx',
            args: ['-y', '@wonderwhy-er/desktop-commander@latest'],
            env: {},
            enabled: true
          }
        ]
      })
    )
    const store = new ConfigStore(path, fakeCrypto)
    expect(store.get().webSearchMigrated).toBe(false)

    store.ensureWebSearchPreset()
    let config = store.get()
    expect(config.webSearchMigrated).toBe(true)
    expect(config.mcpServers.map((server) => server.id)).toContain('web-search')

    // Removing it later must stick: no re-add on the next launch.
    config.mcpServers = config.mcpServers.filter((server) => server.id !== 'web-search')
    store.save(config)
    store.ensureWebSearchPreset()
    expect(store.get().mcpServers.some((server) => server.id === 'web-search')).toBe(false)
  })

  it('migrates the old 20-step default to unlimited', () => {
    const path = tempConfigPath()
    const legacy = defaultConfig()
    legacy.version = 1
    legacy.profiles[0].maxSteps = 20
    writeFileSync(path, JSON.stringify(legacy))

    const migrated = new ConfigStore(path, fakeCrypto).get()
    expect(migrated.profiles[0].maxSteps).toBe(0)
    expect(migrated.version).toBe(2)

    // A deliberately customised limit is left alone.
    legacy.profiles[0].maxSteps = 5
    writeFileSync(path, JSON.stringify(legacy))
    expect(new ConfigStore(path, fakeCrypto).get().profiles[0].maxSteps).toBe(5)
  })

  it('normalizes the window pin flag', () => {
    const path = tempConfigPath()
    writeFileSync(path, JSON.stringify({ windowPinned: true }))
    expect(new ConfigStore(path, fakeCrypto).get().windowPinned).toBe(true)
  })
})

describe('ConfigStore', () => {
  it('returns defaults when no file exists', () => {
    const store = new ConfigStore(tempConfigPath(), fakeCrypto)
    const config = store.get()
    expect(config.profiles[0].baseUrl).toBe('https://api.openai.com/v1')
  })

  it('persists and reloads configuration', () => {
    const path = tempConfigPath()
    const store = new ConfigStore(path, fakeCrypto)
    const config = store.get()
    config.profiles[0].baseUrl = 'https://example.com/v1'
    config.profiles[0].apiKey = 'sk-secret'
    config.profiles[0].model = 'test-model'
    store.save(config)

    const reloaded = new ConfigStore(path, fakeCrypto).get()
    expect(reloaded.profiles[0].baseUrl).toBe('https://example.com/v1')
    expect(reloaded.profiles[0].apiKey).toBe('sk-secret')
    expect(reloaded.profiles[0].model).toBe('test-model')
  })

  it('never writes the plaintext api key', () => {
    const path = tempConfigPath()
    const store = new ConfigStore(path, fakeCrypto)
    const config = store.get()
    config.profiles[0].apiKey = 'sk-very-secret'
    store.save(config)

    const raw = readFileSync(path, 'utf8')
    expect(raw).not.toContain('sk-very-secret')
    expect(raw).toContain('enc:')
  })

  it('falls back to plaintext when encryption is unavailable', () => {
    const path = tempConfigPath()
    const noCrypto: SecretCrypto = {
      available: false,
      encrypt: (v) => v,
      decrypt: (v) => v
    }
    const store = new ConfigStore(path, noCrypto)
    const config = store.get()
    config.profiles[0].apiKey = 'sk-plain'
    store.save(config)
    expect(new ConfigStore(path, noCrypto).get().profiles[0].apiKey).toBe('sk-plain')
  })

  it('returns the active profile', () => {
    const store = new ConfigStore(tempConfigPath(), fakeCrypto)
    const config = store.get()
    const second = { ...config.profiles[0], id: 'second', name: 'second' }
    config.profiles.push(second)
    config.activeProfileId = 'second'
    store.save(config)
    expect(store.getActiveProfile()?.id).toBe('second')
  })

  it('recovers from a corrupt file', () => {
    const path = tempConfigPath()
    const store = new ConfigStore(path, fakeCrypto)
    store.save(store.get())
    // Corrupt the file after a successful save.
    writeFileSync(path, '{ not json')
    const reloaded = new ConfigStore(path, fakeCrypto).get()
    expect(reloaded.profiles).toHaveLength(1)
  })
})

describe('MCP env secrets', () => {
  it('encrypts secret env values on disk and decrypts them on load', () => {
    const path = tempConfigPath()
    const store = new ConfigStore(path, fakeCrypto)
    const config = store.get()
    config.mcpServers.push({
      id: 'brave-search',
      name: 'Brave Search',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-brave-search'],
      env: { BRAVE_API_KEY: 'brave-secret', PLAIN_SETTING: 'visible' },
      enabled: true
    })
    store.save(config)

    const raw = readFileSync(path, 'utf8')
    expect(raw).not.toContain('brave-secret')
    expect(raw).toContain('enc:')
    expect(raw).toContain('visible')

    const reloaded = new ConfigStore(path, fakeCrypto).get()
    const brave = reloaded.mcpServers.find((server) => server.id === 'brave-search')
    expect(brave?.env.BRAVE_API_KEY).toBe('brave-secret')
  })
})
