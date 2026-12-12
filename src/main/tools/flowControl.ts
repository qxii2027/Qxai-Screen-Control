import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import type { FlowControlState } from '@shared/types'

export interface FlowControlOptions {
  preloadPath: string
  rendererUrl?: string
  onInterrupt: () => void
  onToggleDesktop: () => void
}

const WIDTH = 252
const HEIGHT = 58
const MARGIN = 18

const INITIAL: FlowControlState = {
  running: false,
  isolated: false,
  paused: false,
  onAutomation: false,
  label: '',
  round: 0,
  totalRounds: 0,
  step: 0,
  totalSteps: 0
}

/**
 * The small draggable, always-on-top window in the bottom-right corner shown
 * while a flow runs. It is a separate non-activating window so clicking it
 * never steals focus from the app the flow is driving.
 */
export class FlowControl {
  private win: BrowserWindow | null = null
  private state: FlowControlState = { ...INITIAL }
  private ready = false
  private topmostTimer: ReturnType<typeof setInterval> | null = null
  private lastPosition: { x: number; y: number } | null = null

  constructor(private readonly options: FlowControlOptions) {}

  isOpen(): boolean {
    return Boolean(this.win && !this.win.isDestroyed())
  }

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

  show(): void {
    const win = this.ensureWindow()
    if (!win) return
    if (!win.isVisible()) {
      win.showInactive()
      win.moveTop()
    }
    this.startTopmostWatch(win)
    this.sendState()
  }

  update(patch: Partial<FlowControlState>): void {
    const wasRunning = this.state.running
    this.state = { ...this.state, ...patch }
    if (this.state.running && (!wasRunning || !this.isOpen())) this.show()
    if (!this.state.running) {
      this.hide()
      return
    }
    this.sendState()
  }

  hide(): void {
    this.stopTopmostWatch()
    this.state = { ...INITIAL }
    this.sendState()
    const win = this.win
    if (win && !win.isDestroyed() && win.isVisible()) win.hide()
  }

  shutdown(): void {
    this.stopTopmostWatch()
    const win = this.win
    this.win = null
    if (win && !win.isDestroyed()) win.destroy()
  }

  private ensureWindow(): BrowserWindow | null {
    if (this.win && !this.win.isDestroyed()) return this.win
    const workArea = screen.getPrimaryDisplay().workArea
    const position = this.lastPosition ?? {
      x: Math.round(workArea.x + workArea.width - WIDTH - MARGIN),
      y: Math.round(workArea.y + workArea.height - HEIGHT - MARGIN)
    }
    const win = new BrowserWindow({
      x: position.x,
      y: position.y,
      width: WIDTH,
      height: HEIGHT,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      hasShadow: false,
      title: 'QxAI 操作流',
      webPreferences: {
        preload: this.options.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        additionalArguments: ['--qxai-window=flowControl']
      }
    })
    this.win = win
    this.ready = false
    win.setAlwaysOnTop(true, 'screen-saver')
    try {
      // Keep the bar out of screenshots the running flow captures on Windows.
      win.setContentProtection(true)
    } catch {
      // Not supported everywhere; harmless when it fails.
    }
    win.once('ready-to-show', () => {
      if (this.win !== win || win.isDestroyed()) return
      win.showInactive()
      win.moveTop()
    })
    win.on('moved', () => {
      if (this.win !== win || win.isDestroyed()) return
      const bounds = win.getBounds()
      this.lastPosition = { x: bounds.x, y: bounds.y }
    })
    win.on('closed', () => {
      if (this.win === win) {
        this.win = null
        this.ready = false
      }
      this.stopTopmostWatch()
    })
    if (this.options.rendererUrl) {
      void win.loadURL(`${this.options.rendererUrl}?window=flowControl`)
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), {
        query: { window: 'flowControl' }
      })
    }
    win.webContents.on('did-finish-load', () => {
      if (this.win !== win || win.isDestroyed()) return
      this.ready = true
      this.sendState()
    })
    this.startTopmostWatch(win)
    return win
  }

  private sendState(): void {
    const win = this.win
    if (!win || win.isDestroyed() || !this.ready) return
    win.webContents.send('flow-control:state', this.state)
  }

  private startTopmostWatch(win: BrowserWindow): void {
    this.stopTopmostWatch()
    this.topmostTimer = setInterval(() => {
      if (win.isDestroyed() || this.win !== win) {
        this.stopTopmostWatch()
        return
      }
      if (win.isVisible()) {
        win.setAlwaysOnTop(true, 'screen-saver')
        win.moveTop()
      }
    }, 2000)
  }

  private stopTopmostWatch(): void {
    if (!this.topmostTimer) return
    clearInterval(this.topmostTimer)
    this.topmostTimer = null
  }
}

export type { FlowControlState }
