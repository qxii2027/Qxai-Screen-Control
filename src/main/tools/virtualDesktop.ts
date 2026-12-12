import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'

/**
 * Thin wrapper around the vendored MScholtes/VirtualDesktop CLI (MIT).
 *
 * Every command spawns the small helper with a sequence of commands and parses
 * its verbose text output. `/Watch` is a QxAI addition that streams the active
 * desktop so the flow runner can pause before it touches the user's desktop.
 */

export const AUTOMATION_DESKTOP_NAME = 'QxAI Task'
/** The desktop the user is moved to while a flow runs in the background. */
export const USER_DESKTOP_NAME = 'QxAI 工作区'

export interface DesktopSnapshot {
  index: number
  name: string
  automation: boolean
  at: number
}

interface HelperResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

const SELECTED_RE = /Virtual desktop number (\d+)/
const CREATED_RE = /Creating virtual desktop number (\d+)/
const CURRENT_RE = /\(desktop number (\d+)\)/
const WATCH_RE = /^CURRENT (-?\d+) ?(.*)$/

export class VirtualDesktopService {
  private queue: Promise<unknown> = Promise.resolve()
  private watcher: ChildProcess | null = null
  private watcherBuffer = ''
  private snapshot: DesktopSnapshot | null = null
  private readonly listeners = new Set<(snapshot: DesktopSnapshot | null) => void>()
  private unavailable = false

  constructor(private readonly exePath: string) {}

  isAvailable(): boolean {
    return !this.unavailable && existsSync(this.exePath)
  }

  /** Runs helper commands as one pipeline; resolves with the last result. */
  private run(args: string[], timeoutMs = 6000): Promise<HelperResult> {
    if (!this.isAvailable()) {
      return Promise.resolve({ code: -1, stdout: '', stderr: '虚拟桌面组件缺失', timedOut: false })
    }
    const start = (): Promise<HelperResult> =>
      new Promise((resolve) => {
        let timedOut = false
        execFile(
          this.exePath,
          args,
          { windowsHide: true, timeout: timeoutMs, encoding: 'utf8', maxBuffer: 1024 * 1024 },
          (error, stdout, stderr) => {
            const code =
              error && typeof (error as { code?: unknown }).code === 'number'
                ? ((error as { code: number }).code as number)
                : error
                  ? 1
                  : 0
            if (error && (error as { killed?: boolean }).killed) timedOut = true
            resolve({
              code,
              stdout: String(stdout ?? ''),
              stderr: String(stderr ?? ''),
              timedOut
            })
          }
        )
      })
    const next = this.queue.then(start, start)
    this.queue = next.then(
      () => undefined,
      () => undefined
    )
    return next
  }

  /** Current desktop index and name, or null when the helper cannot read it. */
  async current(): Promise<{ index: number; name: string } | null> {
    const result = await this.run(['/GetCurrentDesktop'])
    const index = CURRENT_RE.exec(result.stdout)
    const name = /Current desktop: '(.*)' \(desktop number/.exec(result.stdout)
    if (!index) {
      if (result.code === -1 && result.stderr.includes('缺失')) this.unavailable = true
      return null
    }
    return { index: Number(index[1]), name: name ? name[1] : '' }
  }

  /** Finds (or creates) the reusable automation desktop; returns its index. */
  async ensureAutomationDesktop(): Promise<number> {
    return this.ensureDesktop(AUTOMATION_DESKTOP_NAME)
  }

  /** Finds (or creates) a named desktop; returns its index. */
  async ensureDesktop(name: string): Promise<number> {
    const found = await this.run([`/GetDesktop:${name}`])
    const existing = SELECTED_RE.exec(found.stdout)
    if (existing) return Number(existing[1])
    const created = await this.run(['/New', `/Name:${name}`])
    const match = CREATED_RE.exec(created.stdout)
    if (!match) {
      const detail = (created.stderr || created.stdout).trim()
      throw new Error(
        detail
          ? `无法创建桌面：${detail.slice(0, 160)}`
          : '无法创建虚拟桌面，请确认系统支持虚拟桌面'
      )
    }
    return Number(match[1])
  }

  /** Creates an unnamed desktop without switching to it. */
  async createDesktop(): Promise<number> {
    const created = await this.run(['/New'])
    const match = CREATED_RE.exec(created.stdout)
    if (!match) {
      const detail = (created.stderr || created.stdout).trim()
      throw new Error(
        detail ? `无法创建桌面：${detail.slice(0, 160)}` : '无法创建虚拟桌面'
      )
    }
    return Number(match[1])
  }

  async switchTo(target: number | string): Promise<boolean> {
    const result = await this.run([`/Switch:${target}`])
    if (result.timedOut) return false
    if (/could not find|not found|failed/i.test(result.stdout)) return false
    return !/error|失败/i.test(result.stdout) && result.code !== -1
  }

  async moveWindow(hwnd: string, target: number | string): Promise<boolean> {
    const result = await this.run([`/GetDesktop:${target}`, `/MoveWindowHandle:${hwnd}`])
    if (/not found or move failed/i.test(result.stdout)) return false
    return result.code !== -1
  }

  async pinWindow(hwnd: string): Promise<boolean> {
    const result = await this.run([`/PinWindowHandle:${hwnd}`])
    return /pinned to all desktops/i.test(result.stdout) && result.code !== -1
  }

  async unpinWindow(hwnd: string): Promise<boolean> {
    const result = await this.run([`/UnPinWindowHandle:${hwnd}`])
    return /unpinned/i.test(result.stdout) && result.code !== -1
  }

  getSnapshot(): DesktopSnapshot | null {
    if (!this.snapshot) return null
    if (Date.now() - this.snapshot.at > 1600) return null
    return this.snapshot
  }

  isAutomationActive(): boolean {
    return this.getSnapshot()?.automation === true
  }

  subscribe(listener: (snapshot: DesktopSnapshot | null) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  startWatch(): void {
    if (!this.isAvailable() || this.watcher) return
    this.watcherBuffer = ''
    const child = spawn(this.exePath, ['/Watch'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    })
    this.watcher = child
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => this.consume(chunk))
    const clear = (): void => {
      if (this.watcher === child) this.watcher = null
      this.snapshot = null
      this.notify()
    }
    child.on('exit', clear)
    child.on('error', clear)
  }

  stopWatch(): void {
    const child = this.watcher
    this.watcher = null
    this.snapshot = null
    if (child && !child.killed) {
      try {
        child.kill()
      } catch {
        // Already gone.
      }
    }
    this.notify()
  }

  private consume(chunk: string): void {
    this.watcherBuffer += chunk
    const lines = this.watcherBuffer.split(/\r?\n/)
    this.watcherBuffer = lines.pop() ?? ''
    if (this.watcherBuffer.length > 8192) this.watcherBuffer = ''
    let changed = false
    for (const line of lines) {
      const match = WATCH_RE.exec(line.trim())
      if (!match) continue
      const index = Number(match[1])
      const name = match[2].trim()
      const automation = name === AUTOMATION_DESKTOP_NAME
      const previous = this.snapshot
      this.snapshot = { index, name, automation, at: Date.now() }
      if (!previous || previous.index !== index || previous.automation !== automation) changed = true
    }
    if (changed) this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) listener(this.getSnapshot())
  }
}
