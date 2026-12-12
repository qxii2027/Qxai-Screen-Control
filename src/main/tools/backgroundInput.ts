import { execFile } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { screen } from 'electron'
import type { ToolImage, ToolResult } from '@shared/types'
import type { InputAction } from '../agent/inputControl'

const execFileAsync = promisify(execFile)

export interface BackgroundSnapshot {
  path: string
  windows: number
  foreground: number
  focus: number
}

const HINT = '\n（后台隔离模式不会移动鼠标或抢占前台；需要真实输入时请关闭隔离）'

/**
 * Drives the windows that were on the user's desktop when the flow started,
 * after the user has been moved to another Windows virtual desktop.
 *
 * Everything goes through PostMessage on the target HWND. There is no
 * SendInput, no cursor move and no foreground switch, so the flow never fights
 * the user for the pointer even though Windows only has one input queue.
 *
 * Windows are enumerated once, before the switch: only windows on the
 * automation desktop are visible at that moment and not DWM-cloaked, which is
 * exactly the set the flow may touch.
 */
export class BackgroundInput {
  private snapshot: BackgroundSnapshot | null = null

  constructor(
    private readonly exePath: string,
    private readonly dataDir: string,
    private readonly excludePid: number = process.pid
  ) {}

  isAvailable(): boolean {
    return existsSync(this.exePath)
  }

  hasSnapshot(): boolean {
    return this.snapshot !== null && existsSync(this.snapshot.path)
  }

  snapshotPath(): string | null {
    return this.snapshot?.path ?? null
  }

  /** Ends the session and removes its temp window inventory. */
  discardSnapshot(): void {
    const previous = this.snapshot
    this.snapshot = null
    if (!previous) return
    try {
      rmSync(previous.path, { force: true })
    } catch {
      // The temp file is harmless.
    }
  }

  /** Enumerates the windows on the currently active desktop (call before switching). */
  async captureSnapshot(): Promise<BackgroundSnapshot> {
    if (!this.isAvailable()) throw new Error('后台输入组件缺失')
    this.discardSnapshot()
    const path = join(this.dataDir, `bg-snapshot-${Date.now()}.tsv`)
    const result = await this.exec(['snapshot', '-Out', path, '-ExcludePid', String(this.excludePid)])
    if (result.code !== 0) {
      throw new Error(describe(result.code, result.stderr, '无法读取当前桌面的窗口'))
    }
    const match = /SNAPSHOT (\d+) windows/.exec(result.stdout)
    const windows = match ? Number(match[1]) : 0
    if (windows === 0) throw new Error('当前桌面没有可操作的后台窗口')
    const foreground = Number(/-?foreground=(-?\d+)/.exec(result.stdout)?.[1] ?? 0)
    const focus = Number(/-?focus=(-?\d+)/.exec(result.stdout)?.[1] ?? 0)
    this.snapshot = { path, windows, foreground, focus }
    return this.snapshot
  }

  async run(action: InputAction): Promise<ToolResult> {
    if (!this.hasSnapshot()) {
      return { text: `输入操作失败：后台窗口快照缺失，请重新运行操作流。${HINT}` }
    }
    const snapshot = this.snapshot as BackgroundSnapshot
    const args: string[] = ['-Snapshot', snapshot.path]

    switch (action.type) {
      case 'click': {
        const point = toScreen(action.x, action.y)
        const clicks = action.clicks === 2 ? 2 : 1
        const button = action.button ?? 'left'
        const result = await this.exec([
          'click',
          ...args,
          '-X',
          String(point.x),
          '-Y',
          String(point.y),
          '-Button',
          button,
          '-Clicks',
          String(clicks)
        ])
        if (result.code !== 0) {
          return { text: `输入操作失败：${describe(result.code, result.stderr, '点击失败')}${HINT}` }
        }
        return {
          text: `已在后台点击 (${Math.round(action.x * 100)}%, ${Math.round(action.y * 100)}%)，${button} 键${
            clicks === 2 ? '（双击）' : ''
          }。\n建议调用 agent_capture_screen 确认操作结果。`
        }
      }
      case 'drag': {
        const from = toScreen(action.fromX, action.fromY)
        const to = toScreen(action.toX, action.toY)
        const duration = Number.isFinite(action.durationMs)
          ? Math.max(80, Math.min(3000, Math.round(action.durationMs as number)))
          : 320
        const result = await this.exec([
          'drag',
          ...args,
          '-X',
          String(from.x),
          '-Y',
          String(from.y),
          '-ToX',
          String(to.x),
          '-ToY',
          String(to.y),
          '-Duration',
          String(duration)
        ])
        if (result.code !== 0) {
          return { text: `输入操作失败：${describe(result.code, result.stderr, '拖拽失败')}${HINT}` }
        }
        return {
          text: `已在后台拖拽 ${Math.round(action.fromX * 100)}%,${Math.round(
            action.fromY * 100
          )}% → ${Math.round(action.toX * 100)}%,${Math.round(action.toY * 100)}%。`
        }
      }
      case 'scroll': {
        const amount = Math.max(-20, Math.min(20, Math.round(action.amount)))
        const hasPoint = typeof action.x === 'number' && typeof action.y === 'number'
        const point = hasPoint ? toScreen(action.x as number, action.y as number) : null
        const result = await this.exec([
          'scroll',
          ...args,
          ...(point ? ['-X', String(point.x), '-Y', String(point.y)] : []),
          '-Amount',
          String(amount)
        ])
        if (result.code !== 0) {
          return { text: `输入操作失败：${describe(result.code, result.stderr, '滚动失败')}${HINT}` }
        }
        return { text: `已在后台向${amount >= 0 ? '上' : '下'}滚动 ${Math.abs(amount)} 格。` }
      }
      case 'type': {
        const text = action.text.slice(0, 4000)
        if (!text) return { text: '没有可输入的文本。' }
        const result = await this.exec([
          'type',
          ...args,
          '-TextB64',
          Buffer.from(text, 'utf8').toString('base64')
        ])
        if (result.code !== 0) {
          return { text: `输入操作失败：${describe(result.code, result.stderr, '文字输入失败')}${HINT}` }
        }
        return {
          text: `已在后台输入 ${text.length} 个字符。\n建议调用 agent_capture_screen 确认操作结果。`
        }
      }
      case 'key': {
        const keys = action.keys.trim()
        if (!keys) return { text: '请提供按键组合，例如 ctrl+s。' }
        const result = await this.exec(['key', ...args, '-Keys', keys])
        if (result.code !== 0) {
          return {
            text: `输入操作失败：${describe(result.code, result.stderr, `无法按下 ${keys}`)}${HINT}`
          }
        }
        return { text: `已在后台按下 ${keys}。` }
      }
      case 'focus':
        // Background mode never activates windows; focusing would pull the
        // automation desktop to the front and defeat the isolation.
        return { text: '后台模式下无需激活窗口，已跳过。' }
      default:
        return { text: '未知的输入操作。' }
    }
  }

  /**
   * Renders the automation desktop's windows into one primary-screen image.
   * Used when an AI/diff step captures "the screen" while the user is away.
   */
  async panorama(region?: {
    x: number
    y: number
    width: number
    height: number
  }): Promise<ToolImage> {
    if (!this.hasSnapshot()) throw new Error('后台窗口快照缺失')
    const snapshot = this.snapshot as BackgroundSnapshot
    const output = join(this.dataDir, `bg-panorama-${Date.now()}.jpg`)
    const args = ['panorama', '-Snapshot', snapshot.path, '-Out', output]
    if (region) {
      args.push(
        '-Region',
        [region.x, region.y, region.width, region.height].map((n) => Number(n).toFixed(4)).join(',')
      )
    }
    const result = await this.exec(args)
    if (result.code !== 0) {
      throw new Error(describe(result.code, result.stderr, '后台截图失败'))
    }
    const painted = Number(/PANORAMA windows=(\d+)/.exec(result.stdout)?.[1] ?? 0)
    if (painted === 0) {
      throw new Error('后台任务窗口已经关闭或无法绘制')
    }
    if (!existsSync(output)) throw new Error('系统没有生成后台截图')
    const data = readFileSync(output).toString('base64')
    try {
      rmSync(output, { force: true })
    } catch {
      // The temp image is harmless.
    }
    return { mimeType: 'image/jpeg', data }
  }

  /** Physical-pixel size of the primary screen, matching the helper. */
  primaryPixels(): { width: number; height: number } {
    const display = screen.getPrimaryDisplay()
    const scale = display.scaleFactor || 1
    return {
      width: Math.round(display.bounds.width * scale),
      height: Math.round(display.bounds.height * scale)
    }
  }

  private async exec(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
    try {
      const { stdout, stderr } = await execFileAsync(this.exePath, args, {
        timeout: 20000,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
        encoding: 'utf8'
      })
      return { code: 0, stdout, stderr }
    } catch (error) {
      const failure = error as { code?: number | string; stdout?: string; stderr?: string; message?: string }
      return {
        code: typeof failure.code === 'number' ? failure.code : 9,
        stdout: failure.stdout ?? '',
        stderr: failure.stderr ?? failure.message ?? ''
      }
    }
  }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5
  return Math.max(0, Math.min(1, value))
}

function toScreen(nx: number, ny: number): { x: number; y: number } {
  const display = screen.getPrimaryDisplay()
  const scale = display.scaleFactor || 1
  const width = Math.max(1, Math.round(display.bounds.width * scale))
  const height = Math.max(1, Math.round(display.bounds.height * scale))
  return {
    x: Math.round(clamp01(nx) * (width - 1)),
    y: Math.round(clamp01(ny) * (height - 1))
  }
}

function describe(code: number, stderr: string, fallback: string): string {
  const detail = stderr.replace(/^ERR \d+ /gm, '').trim()
  switch (code) {
    case 3:
      return detail || '后台模式不支持这个按键组合'
    case 4:
      return '点击位置在原桌面没有可操作的任务窗口（后台模式只驱动运行开始时所在桌面的窗口）'
    case 5:
      return detail || '找不到后台输入目标窗口'
    case 6:
      return '后台模式不支持跨窗口拖拽'
    case 7:
      return '目标窗口以管理员权限运行，后台模式无法操作；请以管理员身份运行 QxAI'
    default:
      return detail || fallback
  }
}
