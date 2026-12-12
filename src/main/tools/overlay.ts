import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import type {
  ToolFlow,
  ToolsDonePayload,
  ToolsInitPayload,
  ToolsRunPayload,
  ToolsRunState,
  ToolsZone
} from '@shared/types'
import { AltWatcher } from './altWatcher'
import type { ToolFlowRunner } from './runner'
import type { ToolFlowStore } from './flowStore'
import type { FlowControl } from './flowControl'
import type { FlowDesktopSession } from './flowDesktop'

interface ToolsOverlayOptions {
  preloadPath: string
  rendererUrl?: string
  dataDir: string
  store: ToolFlowStore
  runner: ToolFlowRunner
  control: FlowControl
  desktop: FlowDesktopSession
  onClosed: () => void
  log?: (line: string) => void
}

const MAX_ZONES = 80
const POLL_MS = 50

/**
 * Full-screen transparent overlay for the Tools module.
 *
 * It sits above the taskbar, stays click-through during normal use, and only
 * captures the mouse while Alt is held, the cursor is over its own UI, or a
 * flow is being executed.
 */
export class ToolsOverlay {
  private win: BrowserWindow | null = null
  private initPayload: ToolsInitPayload | null = null
  private readonly alt: AltWatcher
  private zones: ToolsZone[] = []
  private altDown = false
  private cursorInside = false
  private ignoring: boolean | null = null
  private running = false
  private disposed = true
  private bounds = { x: 0, y: 0, width: 0, height: 0 }
  private pollTimer: ReturnType<typeof setInterval> | null = null

  constructor(private readonly options: ToolsOverlayOptions) {
    this.alt = new AltWatcher(options.dataDir)
  }

  isOpen(): boolean {
    return this.win !== null
  }

  isRunning(): boolean {
    return this.running
  }

  getInit(): ToolsInitPayload | null {
    return this.initPayload
  }

  open(flow: ToolFlow | null, mode: 'edit' | 'use'): boolean {
    if (this.win) {
      this.win.show()
      this.win.focus()
      return false
    }
    const display = screen.getPrimaryDisplay()
    const bounds = display.bounds
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      hasShadow: false,
      title: 'QxAI Tools',
      webPreferences: {
        preload: this.options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        additionalArguments: ['--qxai-window=tools']
      }
    })
    this.bounds = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
    this.win = win
    this.disposed = false
    this.running = false
    this.altDown = false
    this.cursorInside = false
    this.ignoring = null
    this.zones = []
    this.initPayload = {
      width: bounds.width,
      height: bounds.height,
      flow,
      mode
    }

    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    win.setBounds({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height })
    win.setIgnoreMouseEvents(true, { forward: true })
    this.ignoring = true

    win.on('closed', () => {
      this.dispose()
    })

    if (this.options.rendererUrl) {
      void win.loadURL(`${this.options.rendererUrl}?window=tools`)
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), {
        query: { window: 'tools' }
      })
    }

    win.webContents.once('did-finish-load', () => {
      if (this.win !== win || win.isDestroyed()) return
      win.show()
      win.focus()
      if (this.initPayload) win.webContents.send('tools:init', this.initPayload)
      this.startWatching()
    })

    win.webContents.on('render-process-gone', () => {
      this.close()
    })

    return true
  }

  close(): void {
    if (this.running) this.options.runner.cancel()
    const win = this.win
    if (win && !win.isDestroyed()) {
      win.destroy()
    } else {
      this.dispose()
    }
  }

  /** Stops timers and destroys the window without notifying the main app. */
  shutdown(): void {
    this.disposed = true
    if (this.running) this.options.runner.cancel()
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    this.alt.stop()
    this.running = false
    const win = this.win
    this.win = null
    this.initPayload = null
    this.zones = []
    if (win && !win.isDestroyed()) win.destroy()
  }

  setZones(zones: unknown): void {
    if (!Array.isArray(zones)) return
    const next: ToolsZone[] = []
    for (const item of zones.slice(0, MAX_ZONES)) {
      if (!item || typeof item !== 'object') continue
      const zone = item as Record<string, unknown>
      const x = Number(zone.x)
      const y = Number(zone.y)
      const width = Number(zone.width)
      const height = Number(zone.height)
      if (![x, y, width, height].every((value) => Number.isFinite(value))) continue
      if (width <= 0 || height <= 0) continue
      next.push({ x, y, width, height })
    }
    this.zones = next
    this.refreshCursorInside()
  }

  sendRunState(state: ToolsRunState): void {
    this.running = state.running
    this.send('tools:run-state', state)
    this.applyMouseIgnore()
  }

  async run(payload: ToolsRunPayload): Promise<{ ok: boolean; error?: string }> {
    if (this.running || this.options.runner.isRunning()) {
      return { ok: false, error: '已有操作流正在执行' }
    }
    if (!this.win || this.win.isDestroyed()) {
      return { ok: false, error: '工具窗口已关闭' }
    }
    if (!payload || !payload.flow || !Array.isArray(payload.flow.steps)) {
      return { ok: false, error: '操作流格式不正确' }
    }
    let flow = payload.flow
    let saved = false
    if (payload.save) {
      try {
        flow = this.options.store.save({
          ...payload.flow,
          name: payload.save.name || payload.flow.name
        })
        saved = true
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        }
      }
    }
    const isolate = payload.runOnNewDesktop ?? flow.runOnNewDesktop === true
    this.running = true
    this.applyMouseIgnore()
    this.options.control.update({
      running: true,
      isolated: isolate,
      paused: false,
      onAutomation: false,
      round: 0,
      totalRounds: 0,
      step: 0,
      totalSteps: 0,
      label: isolate ? '正在准备后台桌面…' : '正在执行…'
    })
    let isolated = false
    try {
      if (isolate) {
        const begun = await this.options.desktop.begin({ overlayHwnd: this.hwnd() })
        if (!begun.ok) {
          this.running = false
          this.applyMouseIgnore()
          this.options.control.update({ running: false })
          return { ok: false, error: begun.error }
        }
        isolated = true
        this.options.control.update({ label: '后台执行中' })
      }
      this.send('tools:run-begin', flow)
      await this.options.runner.run(flow, payload.repeat)
      if (saved) {
        // The runner may have created a conversation for AI steps; keep the
        // saved flow pointing at the conversation it actually wrote to.
        try {
          flow = this.options.store.save(flow)
        } catch {
          // The run itself succeeded; a failed re-save is informational only.
        }
      }
      this.running = false
      this.applyMouseIgnore()
      this.send('tools:done', { ok: true, flow } satisfies ToolsDonePayload)
      return { ok: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.running = false
      this.applyMouseIgnore()
      this.send('tools:done', { ok: false, error: message, flow } satisfies ToolsDonePayload)
      return { ok: false, error: message }
    } finally {
      if (isolated) await this.options.desktop.end()
      this.running = false
      this.applyMouseIgnore()
      this.options.control.update({ running: false })
    }
  }

  /** Native handle of the overlay window; isolated runs pin it for approvals. */
  hwnd(): string | null {
    const win = this.win
    if (!win || win.isDestroyed()) return null
    try {
      const handle = win.getNativeWindowHandle()
      if (handle.length >= 8) return handle.readBigUInt64LE(0).toString()
      return String(handle.readUInt32LE(0))
    } catch {
      return null
    }
  }

  private startWatching(): void {
    this.alt.start((down) => {
      this.altDown = down
      this.send('tools:alt', { down })
      this.applyMouseIgnore()
    })
    if (this.pollTimer) clearInterval(this.pollTimer)
    this.pollTimer = setInterval(() => this.refreshCursorInside(), POLL_MS)
  }

  private refreshCursorInside(): void {
    if (!this.win || this.win.isDestroyed()) return
    const point = screen.getCursorScreenPoint()
    const inside = this.zones.some(
      (zone) =>
        point.x >= this.bounds.x + zone.x &&
        point.x <= this.bounds.x + zone.x + zone.width &&
        point.y >= this.bounds.y + zone.y &&
        point.y <= this.bounds.y + zone.y + zone.height
    )
    if (inside === this.cursorInside) return
    this.cursorInside = inside
    this.applyMouseIgnore()
  }

  private applyMouseIgnore(): void {
    const win = this.win
    if (!win || win.isDestroyed()) return
    const ignore = this.running || (!this.altDown && !this.cursorInside)
    if (this.ignoring === ignore) return
    this.ignoring = ignore
    win.setIgnoreMouseEvents(ignore, { forward: true })
  }

  private send(channel: string, payload: unknown): void {
    const win = this.win
    if (!win || win.isDestroyed()) return
    win.webContents.send(channel, payload)
  }

  private dispose(): void {
    if (this.disposed) return
    this.disposed = true
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    this.alt.stop()
    this.running = false
    this.win = null
    this.initPayload = null
    this.zones = []
    this.altDown = false
    this.cursorInside = false
    this.ignoring = null
    this.options.onClosed()
  }
}
