import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import type {
  AgentConfig,
  AgentProvider,
  ApiProfile,
  AppConfig,
  McpServerConfig
} from '@shared/types'
import { defaultWebSearchServer, isWebSearchServer } from '@shared/mcpPresets'
import { DEFAULT_SYSTEM_PROMPT, defaultMcpServers } from '../mcp/defaults'

export interface SecretCrypto {
  available: boolean
  encrypt(value: string): string
  decrypt(value: string): string
}

export const ENCRYPTED_PREFIX = 'enc:'

function isSecretEnvKey(key: string): boolean {
  return /(api[_-]?key|token|secret|password)/i.test(key)
}

export function defaultProfile(): ApiProfile {
  return {
    id: randomUUID(),
    name: '默认配置',
    baseUrl: 'https://api.openai.com/v1',
    model: '',
    apiKey: '',
    temperature: 0.7,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
    // 0 = unlimited tool-calling steps.
    maxSteps: 0
  }
}

export function defaultConfig(): AppConfig {
  const profile = defaultProfile()
  return {
    version: 2,
    profiles: [profile],
    activeProfileId: profile.id,
    mcpServers: defaultMcpServers(),
    hotkey: 'Alt+Q',
    hideOnBlur: true,
    autoStart: false,
    maxToolResultChars: 40000,
    toolTimeoutMs: 120000,
    desktopContext: true,
    uiPreset: 'secretary',
    language: 'zh',
    webSearchMigrated: true,
    chatMode: 'do',
    thinkingLevel: 'medium',
    fileSandbox: true,
    windowPinned: false,
    agent: {
      provider: 'off',
      autoStart: true,
      cwd: '',
      model: '',
      customCommand: '',
      exposeTools: true
    }
  }
}

function normalizeAgent(raw: unknown): AgentConfig {
  const value = (raw ?? {}) as Partial<AgentConfig>
  const providers: AgentProvider[] = ['off', 'opencode', 'claude', 'codex', 'custom']
  return {
    provider: providers.includes(value.provider as AgentProvider)
      ? (value.provider as AgentProvider)
      : 'off',
    autoStart: value.autoStart !== false,
    cwd: typeof value.cwd === 'string' ? value.cwd : '',
    model: typeof value.model === 'string' ? value.model : '',
    customCommand: typeof value.customCommand === 'string' ? value.customCommand : '',
    exposeTools: value.exposeTools !== false
  }
}

function normalizeProfile(raw: unknown, fallback: ApiProfile): ApiProfile {
  const value = (raw ?? {}) as Partial<ApiProfile>
  return {
    id: typeof value.id === 'string' && value.id ? value.id : fallback.id,
    name: typeof value.name === 'string' ? value.name : fallback.name,
    baseUrl: typeof value.baseUrl === 'string' ? value.baseUrl : fallback.baseUrl,
    model: typeof value.model === 'string' ? value.model : fallback.model,
    apiKey: typeof value.apiKey === 'string' ? value.apiKey : '',
    temperature:
      typeof value.temperature === 'number' && Number.isFinite(value.temperature)
        ? value.temperature
        : fallback.temperature,
    systemPrompt:
      typeof value.systemPrompt === 'string' ? value.systemPrompt : fallback.systemPrompt,
    maxSteps:
      typeof value.maxSteps === 'number' && Number.isFinite(value.maxSteps) && value.maxSteps >= 0
        ? Math.floor(value.maxSteps)
        : fallback.maxSteps
  }
}

function normalizeServer(raw: unknown): McpServerConfig | null {
  const value = (raw ?? {}) as Partial<McpServerConfig>
  if (typeof value.command !== 'string' || !value.command) return null
  return {
    id: typeof value.id === 'string' && value.id ? value.id : randomUUID(),
    name: typeof value.name === 'string' && value.name ? value.name : value.command,
    command: value.command,
    args: Array.isArray(value.args) ? value.args.filter((a): a is string => typeof a === 'string') : [],
    env:
      value.env && typeof value.env === 'object'
        ? Object.fromEntries(
            Object.entries(value.env).filter((entry): entry is [string, string] => {
              return typeof entry[1] === 'string'
            })
          )
        : {},
    enabled: value.enabled !== false,
    cwd: typeof value.cwd === 'string' ? value.cwd : ''
  }
}

export class ConfigStore {
  private config: AppConfig
  private readonly path: string
  private readonly crypto: SecretCrypto

  constructor(path: string, crypto: SecretCrypto) {
    this.path = path
    this.crypto = crypto
    this.config = this.load()
  }

  get encryptionAvailable(): boolean {
    return this.crypto.available
  }

  /**
   * Existing profiles predate the bundled search server. Add it once, then
   * respect the user's choice if they later delete it.
   */
  ensureWebSearchPreset(): void {
    if (this.config.webSearchMigrated) return
    if (!this.config.mcpServers.some(isWebSearchServer)) {
      this.config.mcpServers.push(defaultWebSearchServer())
    }
    this.config.webSearchMigrated = true
    this.save(this.config)
  }

  get(): AppConfig {
    return structuredClone(this.config)
  }

  getActiveProfile(): ApiProfile | undefined {
    return this.config.profiles.find((p) => p.id === this.config.activeProfileId)
  }

  getServerConfigs(): McpServerConfig[] {
    return this.config.mcpServers.map((s) => ({ ...s, args: [...s.args], env: { ...s.env } }))
  }

  save(next: AppConfig): AppConfig {
    const normalized = this.normalize(next)
    const stored = {
      ...normalized,
      profiles: normalized.profiles.map((profile) => ({
        ...profile,
        apiKey:
          profile.apiKey && this.crypto.available
            ? ENCRYPTED_PREFIX + this.crypto.encrypt(profile.apiKey)
            : profile.apiKey
      })),
      mcpServers: normalized.mcpServers.map((server) => ({
        ...server,
        env: Object.fromEntries(
          Object.entries(server.env).map(([key, value]) => [
            key,
            value && this.crypto.available && isSecretEnvKey(key)
              ? ENCRYPTED_PREFIX + this.crypto.encrypt(value)
              : value
          ])
        )
      }))
    }
    mkdirSync(dirname(this.path), { recursive: true })
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify(stored, null, 2), 'utf8')
    renameSync(tmp, this.path)
    this.config = normalized
    return structuredClone(this.config)
  }

  private load(): AppConfig {
    const defaults = defaultConfig()
    if (!existsSync(this.path)) return defaults

    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<AppConfig>
      return this.normalize(parsed)
    } catch {
      return defaults
    }
  }

  private normalize(raw: Partial<AppConfig>): AppConfig {
    const defaults = defaultConfig()
    const fallbackProfile = defaults.profiles[0]
    const rawProfiles = Array.isArray(raw.profiles) ? raw.profiles : []
    const profiles = rawProfiles.length
      ? rawProfiles.map((p) => normalizeProfile(p, fallbackProfile))
      : [fallbackProfile]

    const decrypted = profiles.map((profile) => ({
      ...profile,
      apiKey: profile.apiKey.startsWith(ENCRYPTED_PREFIX)
        ? this.crypto.decrypt(profile.apiKey.slice(ENCRYPTED_PREFIX.length))
        : profile.apiKey
    }))
    // Version 1 shipped with a hard 20-step default. Version 2 treats 0 as
    // unlimited; migrate profiles that still carry the old default so existing
    // installations get the new behaviour without touching custom limits.
    const configVersion = typeof raw.version === 'number' ? raw.version : 1
    const migratedProfiles = decrypted.map((profile) =>
      configVersion < 2 && profile.maxSteps === 20 ? { ...profile, maxSteps: 0 } : profile
    )

    const rawServers = Array.isArray(raw.mcpServers) ? raw.mcpServers : null
    const mcpServers = (
      rawServers === null
        ? defaults.mcpServers
        : rawServers.map(normalizeServer).filter((s): s is McpServerConfig => s !== null)
    ).map((server) => ({
      ...server,
      env: Object.fromEntries(
        Object.entries(server.env).map(([key, value]) => [
          key,
          value.startsWith(ENCRYPTED_PREFIX) && this.crypto.available
            ? this.crypto.decrypt(value.slice(ENCRYPTED_PREFIX.length))
            : value
        ])
      )
    }))

    const activeProfileId = decrypted.some((p) => p.id === raw.activeProfileId)
      ? (raw.activeProfileId as string)
      : decrypted[0].id

    return {
      version: 2,
      profiles: migratedProfiles,
      activeProfileId,
      mcpServers,
      hotkey: typeof raw.hotkey === 'string' && raw.hotkey ? raw.hotkey : defaults.hotkey,
      hideOnBlur: raw.hideOnBlur !== false,
      autoStart: raw.autoStart === true,
      maxToolResultChars:
        typeof raw.maxToolResultChars === 'number' && raw.maxToolResultChars > 0
          ? raw.maxToolResultChars
          : defaults.maxToolResultChars,
      toolTimeoutMs:
        typeof raw.toolTimeoutMs === 'number' && raw.toolTimeoutMs > 0
          ? raw.toolTimeoutMs
          : defaults.toolTimeoutMs,
      desktopContext: raw.desktopContext !== false,
      uiPreset:
        raw.uiPreset === 'glass'
          ? 'glass'
          : raw.uiPreset === 'minimal'
            ? 'minimal'
            : raw.uiPreset === 'brutal'
              ? 'brutal'
              : 'secretary',
      language: raw.language === 'en' ? 'en' : 'zh',
      webSearchMigrated: raw.webSearchMigrated === true,
      chatMode: raw.chatMode === 'say' ? 'say' : 'do',
      thinkingLevel:
        raw.thinkingLevel === 'low' || raw.thinkingLevel === 'high'
          ? raw.thinkingLevel
          : 'medium',
      fileSandbox: raw.fileSandbox !== false,
      windowPinned: raw.windowPinned === true,
      agent: normalizeAgent(raw.agent)
    }
  }
}
