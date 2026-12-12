import { desktopCapturer, screen } from 'electron'
import { cp } from 'node:fs/promises'
import { existsSync, mkdirSync, readdirSync, statSync, type Dirent } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import type { OpenAITool, ToolImage, ToolResult } from '@shared/types'
import type { DesktopContextService } from '../desktopContext'
import { InputController, type InputAction } from './inputControl'

/** Routes AI tool actions to the automation desktop while a flow is isolated. */
export interface AgentBackgroundBridge {
  active: () => boolean
  input: (action: InputAction) => Promise<ToolResult>
  screen: () => Promise<ToolImage | null>
}

const SCREENSHOT_SIZE = { width: 1600, height: 1000 }
const JPEG_QUALITY = 82

const OBSERVATION_TOOLS = new Set([
  'agent_capture_screen',
  'agent_capture_window',
  'agent_list_desktops',
  'agent_wait'
])

const INPUT_TOOLS = new Set([
  'agent_click',
  'agent_drag',
  'agent_type',
  'agent_key',
  'agent_scroll',
  'agent_focus_window'
])

/** Tools that copy and inspect files inside QxAI's sandbox directory. */
const SANDBOX_TOOLS = new Set(['sandbox_status', 'sandbox_import', 'sandbox_list'])

/**
 * Tools that only observe state. Say mode exposes exactly these, so the model
 * can look at the screen or the sandbox but cannot change the computer.
 */
const READ_ONLY_TOOLS = new Set([
  ...OBSERVATION_TOOLS,
  'sandbox_status',
  'sandbox_list'
])

const TOOL_NAMES = new Set([
  ...OBSERVATION_TOOLS,
  ...INPUT_TOOLS,
  ...SANDBOX_TOOLS
])

/**
 * Read-only observation tools, computer-control input tools and the file
 * sandbox.
 *
 * Observation tools and sandbox tools are auto-approved. Input tools are
 * routed through the normal per-call approval gate (or the conversation-wide
 * allow-all switch), because they actually move the mouse and type on the
 * user's machine.
 */
export class BuiltinToolRegistry {
  private readonly desktopContext: DesktopContextService
  private readonly input: InputController
  private readonly sandboxDir: string
  private sandboxEnabled = true
  private backgroundBridge: AgentBackgroundBridge | null = null

  constructor(desktopContext: DesktopContextService, dataDir: string) {
    this.desktopContext = desktopContext
    this.input = new InputController(dataDir)
    this.sandboxDir = join(dataDir, 'sandbox')
  }

  setBackgroundBridge(bridge: AgentBackgroundBridge | null): void {
    this.backgroundBridge = bridge
  }

  private runInput(action: InputAction): Promise<ToolResult> {
    const bridge = this.backgroundBridge
    if (bridge?.active()) return bridge.input(action)
    return this.input.run(action)
  }

  /** Hides sandbox tools when the user turned the sandbox off. */
  setSandboxEnabled(enabled: boolean): void {
    this.sandboxEnabled = enabled
  }

  sandboxPath(): string {
    return this.sandboxDir
  }

  isBuiltin(name: string): boolean {
    return TOOL_NAMES.has(name)
  }

  isAutoApproved(name: string): boolean {
    return OBSERVATION_TOOLS.has(name) || SANDBOX_TOOLS.has(name)
  }

  /** True for tools that only observe state and never change the computer. */
  isReadOnly(name: string): boolean {
    return READ_ONLY_TOOLS.has(name)
  }

  isInputTool(name: string): boolean {
    return INPUT_TOOLS.has(name)
  }

  definitions(): OpenAITool[] {
    const tools: OpenAITool[] = [
      {
        type: 'function',
        function: {
          name: 'agent_capture_screen',
          description:
            '截取用户当前所在虚拟桌面主屏幕的画面，返回 JPEG 图片。点击/拖拽坐标使用 0~1 相对坐标（左上 0,0，右下 1,1），与这张截图对应。只能看到当前桌面；其他桌面的窗口用 agent_capture_window。',
          parameters: { type: 'object', properties: {}, additionalProperties: false }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_capture_window',
          description:
            '截取指定窗口的画面并返回 JPEG 图片，可用于其他虚拟桌面上的窗口。title 传窗口标题或其中一段文字。窗口截图用于观察；点击坐标请基于 agent_capture_screen 的全屏截图，或先 focus 该窗口再截屏。',
          parameters: {
            type: 'object',
            properties: {
              title: { type: 'string', description: '窗口标题或标题中的一段唯一文字' }
            },
            required: ['title'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_list_desktops',
          description:
            '重新读取所有 Windows 虚拟桌面上的窗口标题、进程名与资源管理器文件夹路径。',
          parameters: { type: 'object', properties: {}, additionalProperties: false }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_click',
          description:
            '控制鼠标在屏幕坐标处点击（会实际操作电脑，需要用户确认）。坐标是 0~1 的相对位置：左上角 (0,0)，右下角 (1,1)，与 agent_capture_screen 的截图对应。点击前建议先截图确认目标位置。',
          parameters: {
            type: 'object',
            properties: {
              x: { type: 'number', minimum: 0, maximum: 1, description: '横向相对坐标 0~1' },
              y: { type: 'number', minimum: 0, maximum: 1, description: '纵向相对坐标 0~1' },
              button: {
                type: 'string',
                enum: ['left', 'right', 'middle'],
                description: '鼠标按键，默认 left'
              },
              clicks: {
                type: 'integer',
                enum: [1, 2],
                description: '点击次数，1=单击，2=双击，默认 1'
              }
            },
            required: ['x', 'y'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_drag',
          description:
            '按住鼠标左键从起点拖拽到终点（会实际操作电脑，需要用户确认）。坐标同样使用 0~1 相对坐标。',
          parameters: {
            type: 'object',
            properties: {
              fromX: { type: 'number', minimum: 0, maximum: 1 },
              fromY: { type: 'number', minimum: 0, maximum: 1 },
              toX: { type: 'number', minimum: 0, maximum: 1 },
              toY: { type: 'number', minimum: 0, maximum: 1 }
            },
            required: ['fromX', 'fromY', 'toX', 'toY'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_type',
          description:
            '向当前焦点窗口输入文本（支持中文），会实际操作电脑，需要用户确认。先点击目标输入框或用 agent_focus_window 聚焦窗口。',
          parameters: {
            type: 'object',
            properties: {
              text: { type: 'string', description: '要输入的文本' }
            },
            required: ['text'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_key',
          description:
            '按下按键或组合键，例如 enter、esc、tab、ctrl+s、ctrl+shift+esc、alt+tab、win+d。会实际操作电脑，需要用户确认。',
          parameters: {
            type: 'object',
            properties: {
              keys: { type: 'string', description: '组合键，用 + 分隔，例如 ctrl+s' }
            },
            required: ['keys'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_scroll',
          description:
            '在指定位置滚动鼠标滚轮（会实际操作电脑，需要用户确认）。amount 为正数向上、负数向下，每格约 120 单位。',
          parameters: {
            type: 'object',
            properties: {
              x: { type: 'number', minimum: 0, maximum: 1 },
              y: { type: 'number', minimum: 0, maximum: 1 },
              amount: { type: 'number', description: '滚动格数，正数向上，负数向下' }
            },
            required: ['amount'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_focus_window',
          description:
            '按窗口标题激活/前置窗口（会实际操作电脑，需要用户确认）。跨虚拟桌面的窗口会被切换过去。',
          parameters: {
            type: 'object',
            properties: {
              title: { type: 'string', description: '窗口标题或标题中的一段文字' }
            },
            required: ['title'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'agent_wait',
          description: '等待一段时间，让界面完成加载或动画（100~5000 毫秒）。',
          parameters: {
            type: 'object',
            properties: {
              ms: { type: 'integer', minimum: 100, maximum: 5000 }
            },
            required: ['ms'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'sandbox_status',
          description:
            '查看 QxAI 文件沙箱的目录、文件数量和占用大小。沙箱用于放置需要反复修改或试验的文件副本，避免弄乱原文件。',
          parameters: { type: 'object', properties: {}, additionalProperties: false }
        }
      },
      {
        type: 'function',
        function: {
          name: 'sandbox_import',
          description:
            '把电脑上的一个文件或文件夹复制进 QxAI 文件沙箱，返回沙箱内的新路径，之后可以用其他文件工具在该路径上操作。需要多次修改、试验、生成中间文件时使用。大文件（如超过 200MB）、网络盘文件或正在被程序占用、需要就地生效的文件不要复制，直接在原位置处理以节省时间。',
          parameters: {
            type: 'object',
            properties: {
              path: { type: 'string', description: '要导入的文件或文件夹的绝对路径' },
              name: {
                type: 'string',
                description: '可选：在沙箱中使用的名称，留空则沿用原文件名'
              }
            },
            required: ['path'],
            additionalProperties: false
          }
        }
      },
      {
        type: 'function',
        function: {
          name: 'sandbox_list',
          description:
            '列出沙箱根目录或沙箱内某个子路径下的文件与文件夹，用于确认导入结果。只能查看沙箱内部的路径。',
          parameters: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: '可选：沙箱内的相对路径（例如刚导入的文件夹名），留空查看根目录'
              }
            },
            additionalProperties: false
          }
        }
      },
    ]
    let result = tools
    if (!this.sandboxEnabled) {
      result = result.filter((tool) => !SANDBOX_TOOLS.has(tool.function.name))
    }
    return result
  }

  async call(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    switch (name) {
      case 'agent_capture_screen':
        return this.captureScreen()
      case 'agent_capture_window':
        return this.captureWindow(String(args.title ?? ''))
      case 'agent_list_desktops':
        return { text: await this.desktopContext.getFormatted() }
      case 'agent_wait': {
        const ms = Math.max(100, Math.min(5000, Number(args.ms) || 500))
        await new Promise((resolve) => setTimeout(resolve, ms))
        return { text: `已等待 ${ms} 毫秒。` }
      }
      case 'agent_click':
        return this.runInput({
          type: 'click',
          x: Number(args.x),
          y: Number(args.y),
          button: normalizeButton(args.button),
          clicks: Number(args.clicks) === 2 ? 2 : 1
        })
      case 'agent_drag':
        return this.runInput({
          type: 'drag',
          fromX: Number(args.fromX),
          fromY: Number(args.fromY),
          toX: Number(args.toX),
          toY: Number(args.toY)
        })
      case 'agent_type':
        return this.runInput({ type: 'type', text: String(args.text ?? '') })
      case 'agent_key':
        return this.runInput({ type: 'key', keys: String(args.keys ?? '') })
      case 'agent_scroll':
        return this.runInput({
          type: 'scroll',
          x: typeof args.x === 'number' ? Number(args.x) : undefined,
          y: typeof args.y === 'number' ? Number(args.y) : undefined,
          amount: Number(args.amount) || 0
        })
      case 'agent_focus_window':
        return this.focusWindow(String(args.title ?? ''))
      case 'sandbox_status':
        return this.sandboxStatus()
      case 'sandbox_import':
        return this.sandboxImport(
          String(args.path ?? ''),
          typeof args.name === 'string' ? args.name : ''
        )
      case 'sandbox_list':
        return this.sandboxList(typeof args.path === 'string' ? args.path : '')
      default:
        return { text: `未知的内置工具：${name}` }
    }
  }

  private async sandboxStatus(): Promise<ToolResult> {
    if (!this.sandboxEnabled) {
      return { text: '文件沙箱已关闭，可以在设置中打开；也可以直接在原位置处理文件。' }
    }
    this.ensureSandbox()
    let files = 0
    let directories = 0
    let bytes = 0
    try {
      const scan = (dir: string, depth: number): void => {
        if (depth > 6 || files >= 5000) return
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const path = join(dir, entry.name)
          try {
            if (entry.isDirectory()) {
              directories += 1
              scan(path, depth + 1)
            } else if (entry.isFile()) {
              files += 1
              bytes += statSync(path).size
            }
          } catch {
            // Skip entries that vanished or cannot be read.
          }
        }
      }
      scan(this.sandboxDir, 0)
    } catch {
      // An empty or unreadable sandbox is still usable.
    }
    return {
      text: [
        `文件沙箱目录：${this.sandboxDir}`,
        `当前内容：${files} 个文件、${directories} 个文件夹，约 ${formatBytes(bytes)}。`,
        '需要反复修改或试验的文件先用 sandbox_import 复制进来；大文件、网络盘或需要就地生效的文件直接在原位置处理。'
      ].join('\n')
    }
  }

  private async sandboxImport(source: string, requestedName: string): Promise<ToolResult> {
    if (!this.sandboxEnabled) {
      return { text: '文件沙箱已关闭，可以在设置中打开；也可以直接在原位置处理文件。' }
    }
    const raw = stripQuotes(source.trim())
    if (!raw) return { text: '请提供要导入沙箱的文件或文件夹绝对路径。' }
    let info: ReturnType<typeof statSync>
    try {
      info = statSync(raw)
    } catch {
      return { text: `找不到路径：${raw}` }
    }
    const isDirectory = info.isDirectory()
    if (!isDirectory && !info.isFile()) {
      return { text: `这个路径不是普通文件或文件夹：${raw}` }
    }
    this.ensureSandbox()
    const sandboxRoot = resolve(this.sandboxDir)
    const absolute = resolve(raw)
    if (absolute === sandboxRoot || absolute.startsWith(sandboxRoot + sep)) {
      return { text: `这个路径已经在沙箱里：${absolute}` }
    }
    const suggested = sanitizeName(requestedName) || basename(raw) || '导入项'
    const destination = uniqueDestination(this.sandboxDir, suggested, isDirectory)
    try {
      await cp(absolute, destination, {
        recursive: true,
        force: false,
        errorOnExist: true
      })
    } catch (error) {
      return {
        text: `导入沙箱失败：${error instanceof Error ? error.message : String(error)}`
      }
    }
    const size = isDirectory ? '' : `，大小 ${formatBytes(info.size)}`
    return {
      text: [
        `已导入到沙箱：${destination}`,
        `${isDirectory ? '文件夹' : '文件'}${size}。之后可以直接用这个沙箱路径继续处理，不会影响原文件。`
      ].join('\n')
    }
  }

  private async sandboxList(relative: string): Promise<ToolResult> {
    if (!this.sandboxEnabled) {
      return { text: '文件沙箱已关闭，可以在设置中打开。' }
    }
    this.ensureSandbox()
    const sandboxRoot = resolve(this.sandboxDir)
    const target = relative.trim() ? resolve(sandboxRoot, relative.trim()) : sandboxRoot
    if (target !== sandboxRoot && !target.startsWith(sandboxRoot + sep)) {
      return { text: '只能查看沙箱内部的路径。' }
    }
    let info: ReturnType<typeof statSync>
    try {
      info = statSync(target)
    } catch {
      return { text: `沙箱里没有这个路径：${relative}` }
    }
    if (!info.isDirectory()) {
      return { text: `这是文件：${target}（${formatBytes(info.size)}）` }
    }
    let entries: Dirent[] = []
    try {
      entries = readdirSync(target, { withFileTypes: true })
    } catch (error) {
      return {
        text: `读取沙箱失败：${error instanceof Error ? error.message : String(error)}`
      }
    }
    if (entries.length === 0) {
      return { text: `沙箱目录 ${target} 是空的。用 sandbox_import 导入文件或文件夹。` }
    }
    const lines = entries.slice(0, 200).map((entry) => {
      if (entry.isDirectory()) return `- ${entry.name}/（文件夹）`
      try {
        return `- ${entry.name}（${formatBytes(statSync(join(target, entry.name)).size)}）`
      } catch {
        return `- ${entry.name}`
      }
    })
    const more = entries.length > 200 ? `\n…还有 ${entries.length - 200} 项未列出` : ''
    return { text: `沙箱目录：${target}\n${lines.join('\n')}${more}` }
  }

  private ensureSandbox(): void {
    try {
      mkdirSync(this.sandboxDir, { recursive: true })
    } catch {
      // A failed create surfaces as a copy error with a clearer message.
    }
  }

  private async captureScreen(): Promise<ToolResult> {
    const bridge = this.backgroundBridge
    if (bridge?.active()) {
      try {
        const image = await bridge.screen()
        if (!image) return { text: '后台任务桌面截图失败。' }
        return {
          text: '已截取后台任务桌面。点击/拖拽请使用 0~1 相对坐标（左上 0,0，右下 1,1），与这张截图对应。',
          images: [image]
        }
      } catch (error) {
        return {
          text: `后台任务桌面截图失败：${error instanceof Error ? error.message : String(error)}`
        }
      }
    }
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: SCREENSHOT_SIZE
      })
      if (sources.length === 0) return { text: '当前桌面截图失败：系统没有返回屏幕源。' }
      const primaryId = String(screen.getPrimaryDisplay().id)
      const source = sources.find((item) => item.display_id === primaryId) ?? sources[0]
      if (!source || source.thumbnail.isEmpty()) {
        return { text: '当前桌面截图失败：屏幕缩略图为空。' }
      }
      const size = source.thumbnail.getSize()
      const jpeg = source.thumbnail.toJPEG(JPEG_QUALITY)
      return {
        text: `已截取当前桌面屏幕（${size.width}×${size.height}）。点击/拖拽请使用 0~1 相对坐标（左上 0,0，右下 1,1），与这张截图对应。`,
        images: [{ mimeType: 'image/jpeg', data: jpeg.toString('base64') }]
      }
    } catch (error) {
      return {
        text: `当前桌面截图失败：${error instanceof Error ? error.message : String(error)}`
      }
    }
  }

  private async captureWindow(title: string): Promise<ToolResult> {
    const query = title.trim().toLowerCase()
    if (!query) return { text: '请提供窗口标题或标题中的一段文字。' }

    try {
      const sources = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: SCREENSHOT_SIZE,
        fetchWindowIcons: false
      })
      const matches = sources.filter(
        (source) => source.name && source.name.toLowerCase().includes(query)
      )
      const usable = matches.filter((source) => !source.thumbnail.isEmpty())
      if (usable.length === 1) {
        const source = usable[0]
        const size = source.thumbnail.getSize()
        const jpeg = source.thumbnail.toJPEG(JPEG_QUALITY)
        return {
          text: `已截取窗口「${source.name}」（${size.width}×${size.height}）。窗口截图用于观察；点击请使用 agent_capture_screen 的全屏截图与 0~1 相对坐标。`,
          images: [{ mimeType: 'image/jpeg', data: jpeg.toString('base64') }]
        }
      }
      if (usable.length > 1) {
        return {
          text: `匹配到多个窗口，请提供更精确的标题片段：\n${usable
            .slice(0, 10)
            .map((source) => `- ${source.name}`)
            .join('\n')}`
        }
      }
    } catch {
      // Fall through to PrintWindow below.
    }

    return this.desktopContext.captureWindow(title)
  }

  private async focusWindow(title: string): Promise<ToolResult> {
    const query = title.trim().toLowerCase()
    if (!query) return { text: '请提供窗口标题或标题中的一段文字。' }
    const context = await this.desktopContext.get()
    const matches = context.windows.filter(
      (window) =>
        window.title.toLowerCase().includes(query) ||
        window.processName.toLowerCase().includes(query)
    )
    const unique = matches.filter(
      (window, index, all) =>
        all.findIndex((item) => item.hwnd === window.hwnd && item.title === window.title) === index
    )
    if (unique.length === 0) {
      return {
        text: `未找到标题包含「${title}」的窗口。当前可见窗口：\n${context.windows
          .slice(0, 10)
          .map((window) => `- ${window.processName}：${window.title}`)
          .join('\n')}`
      }
    }
    if (unique.length > 1) {
      return {
        text: `匹配到多个窗口，请提供更精确的标题片段：\n${unique
          .slice(0, 10)
          .map((window) => `- ${window.processName}：${window.title}`)
          .join('\n')}`
      }
    }
    const target = unique[0]
    if (!target.hwnd) return { text: `窗口「${target.title}」没有有效的窗口句柄。` }
    return this.runInput({ type: 'focus', hwnd: target.hwnd })
  }
}

function normalizeButton(value: unknown): 'left' | 'right' | 'middle' {
  if (value === 'right' || value === 'middle') return value
  return 'left'
}

function stripQuotes(value: string): string {
  return value.replace(/^["']+|["']+$/g, '')
}

function sanitizeName(value: string): string {
  return value
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/^\.+/, '')
    .slice(0, 120)
}

function uniqueDestination(dir: string, name: string, isDirectory: boolean): string {
  const dot = isDirectory ? -1 : name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ''
  let candidate = join(dir, name)
  let index = 2
  while (existsSync(candidate)) {
    candidate = join(dir, `${stem}-${index}${extension}`)
    index += 1
  }
  return candidate
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}
