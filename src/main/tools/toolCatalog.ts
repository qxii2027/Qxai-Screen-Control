import type { OpenAITool, ToolCatalogEntry } from '@shared/types'
import { parseNamespacedToolName } from '../agent/toolNames'

const BUILTIN_NAMES: Record<string, string> = {
  agent_capture_screen: '截取屏幕',
  agent_capture_window: '截取窗口',
  agent_list_desktops: '列出桌面窗口',
  agent_wait: '等待',
  agent_click: '点击鼠标',
  agent_drag: '拖动鼠标',
  agent_type: '输入文字',
  agent_key: '按下按键',
  agent_scroll: '滚动滚轮',
  agent_focus_window: '聚焦窗口',
  sandbox_status: '查看沙箱',
  sandbox_import: '导入沙箱',
  sandbox_list: '列出沙箱'
}

const WORD_MAP: Record<string, string> = {
  read: '读取',
  write: '写入',
  edit: '编辑',
  create: '创建',
  delete: '删除',
  remove: '移除',
  move: '移动',
  copy: '复制',
  rename: '重命名',
  list: '列出',
  search: '搜索',
  find: '查找',
  get: '获取',
  set: '设置',
  update: '更新',
  add: '添加',
  file: '文件',
  files: '文件',
  directory: '目录',
  folder: '文件夹',
  path: '路径',
  content: '内容',
  info: '信息',
  command: '命令',
  execute: '执行',
  run: '运行',
  process: '进程',
  processes: '进程',
  start: '启动',
  stop: '停止',
  kill: '结束',
  output: '输出',
  input: '输入',
  browser: '浏览器',
  page: '页面',
  navigate: '导航',
  screenshot: '截图',
  screenshot_page: '页面截图',
  click: '点击',
  type: '输入',
  press: '按下',
  key: '按键',
  keys: '按键',
  open: '打开',
  close: '关闭',
  window: '窗口',
  windows: '窗口',
  desktop: '桌面',
  sandbox: '沙箱',
  network: '网络',
  request: '请求',
  http: 'HTTP',
  url: '网址',
  image: '图片',
  images: '图片',
  text: '文字',
  data: '数据',
  system: '系统',
  usage: '使用情况',
  stats: '统计',
  performance: '性能',
  computer: '电脑',
  mouse: '鼠标',
  keyboard: '键盘',
  scroll: '滚动',
  drag: '拖动',
  wait: '等待',
  sleep: '休眠',
  latest: '最新',
  news: '新闻',
  weather: '天气',
  translate: '翻译',
  summarize: '总结',
  analysis: '分析',
  code: '代码',
  terminal: '终端',
  shell: '命令行',
  find_files: '查找文件',
  search_files: '搜索文件',
  read_file: '读取文件',
  write_file: '写入文件'
}

export function chineseToolName(name: string): string {
  if (BUILTIN_NAMES[name]) return BUILTIN_NAMES[name]
  const parsed = parseNamespacedToolName(name)
  const base = parsed?.tool ?? name
  const tokens = base.toLowerCase().split(/[_-]+/).filter(Boolean)
  if (tokens.length === 0) return base
  let translated = 0
  const pieces = tokens.map((token) => {
    const mapped = WORD_MAP[token]
    if (mapped) translated += 1
    return mapped ?? token
  })
  if (translated === 0) return base
  // Keep any untranslated English tokens readable next to Chinese words.
  return pieces
    .map((piece, index) =>
      /^[A-Za-z0-9.]+$/.test(piece) && index > 0 ? ` ${piece}` : piece
    )
    .join('')
}

export function buildToolCatalog(
  mcpTools: OpenAITool[],
  builtinTools: OpenAITool[],
  isAutoApproved: (name: string) => boolean
): ToolCatalogEntry[] {
  const seen = new Set<string>()
  const entries: ToolCatalogEntry[] = []
  const add = (tool: OpenAITool, server: string): void => {
    const name = tool.function.name
    if (!name || seen.has(name)) return
    seen.add(name)
    entries.push({
      name,
      server,
      chinese: chineseToolName(name),
      description: tool.function.description.slice(0, 240),
      autoApproved: isAutoApproved(name)
    })
  }
  for (const tool of builtinTools) add(tool, 'QxAI')
  for (const tool of mcpTools) {
    const parsed = parseNamespacedToolName(tool.function.name)
    add(tool, parsed?.server ?? 'MCP')
  }
  return entries.sort((a, b) => {
    if (a.autoApproved !== b.autoApproved) return a.autoApproved ? -1 : 1
    return a.chinese.localeCompare(b.chinese, 'zh-CN')
  })
}

export function toolLabel(name: string): string {
  return `${chineseToolName(name)}(${name})`
}
