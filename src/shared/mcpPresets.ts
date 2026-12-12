import type { McpServerConfig } from './types'

export interface McpPreset {
  id: string
  name: string
  description: string
  command: string
  args: string[]
  env: Record<string, string>
  requiresKey: boolean
}

/**
 * Ready-made MCP servers for web search. These are maintained open-source
 * projects — QxAI only launches them over stdio; it does not implement search
 * itself.
 */
export const MCP_PRESETS: McpPreset[] = [
  {
    id: 'web-search',
    name: '百度搜索',
    description: '中文网页搜索与网页抓取，无需 API Key',
    command: 'npx',
    args: ['-y', 'baidu-search-mcp', '--max-result=8', '--fetch-content-count=1'],
    env: {},
    requiresKey: false
  },
  {
    id: 'duckduckgo-search',
    name: 'DuckDuckGo',
    description: '网页搜索与内容抓取，无需 API Key',
    command: 'npx',
    args: ['-y', 'duckduckgo-websearch'],
    env: {},
    requiresKey: false
  },
  {
    id: 'ddg-advanced',
    name: 'DuckDuckGo 增强',
    description: '搜索、新闻、图片、视频与网页抓取，无需 API Key',
    command: 'npx',
    args: ['-y', 'ddg-search-mcp'],
    env: {},
    requiresKey: false
  },
  {
    id: 'brave-search',
    name: 'Brave Search',
    description: '高质量英文搜索，需要在环境变量填写 BRAVE_API_KEY',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-brave-search'],
    env: { BRAVE_API_KEY: '' },
    requiresKey: true
  },
  {
    id: 'tavily-search',
    name: 'Tavily',
    description: '面向 AI 的搜索与抓取，需要在环境变量填写 TAVILY_API_KEY',
    command: 'npx',
    args: ['-y', 'tavily-mcp'],
    env: { TAVILY_API_KEY: '' },
    requiresKey: true
  },
  {
    id: 'browser-sandbox',
    name: '浏览器沙箱',
    description: '微软官方 Playwright MCP：独立无头浏览器，可搜索、打开网页、点击并读取页面',
    command: 'npx',
    args: ['-y', '@playwright/mcp@latest', '--browser', 'msedge', '--headless', '--isolated'],
    env: {},
    requiresKey: false
  },
  {
    id: 'exa-search',
    name: 'Exa',
    description: '语义搜索与网页抓取，需要在环境变量填写 EXA_API_KEY',
    command: 'npx',
    args: ['-y', 'exa-mcp-server'],
    env: { EXA_API_KEY: '' },
    requiresKey: true
  }
]

const SEARCH_MARKERS = [
  'baidu-search-mcp',
  'duckduckgo-websearch',
  'ddg-search-mcp',
  'server-brave-search',
  'tavily-mcp',
  'exa-mcp-server'
]

export function isWebSearchServer(server: McpServerConfig): boolean {
  const text = `${server.command} ${server.args.join(' ')}`.toLowerCase()
  return SEARCH_MARKERS.some((marker) => text.includes(marker))
}

export function defaultWebSearchServer(): McpServerConfig {
  const preset = MCP_PRESETS[0]
  return {
    id: preset.id,
    name: preset.name,
    command: preset.command,
    args: [...preset.args],
    env: { ...preset.env },
    enabled: true
  }
}

export function presetToServer(preset: McpPreset): McpServerConfig {
  return {
    id: preset.id,
    name: preset.name,
    command: preset.command,
    args: [...preset.args],
    env: { ...preset.env },
    enabled: true
  }
}
